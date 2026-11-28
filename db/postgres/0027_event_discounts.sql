-- One best offer per order. Prices and redemption identities survive refunds.
CREATE TABLE event_discount_settings (
  event_id text PRIMARY KEY,
  owner_id text NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  settings jsonb NOT NULL CHECK(jsonb_typeof(settings)='object' AND jsonb_typeof(settings->'offers')='array' AND jsonb_array_length(settings->'offers')<=50),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_registrations(event_id,owner_id) ON DELETE CASCADE
);
CREATE TABLE event_order_quotes (
  id text PRIMARY KEY,
  event_id text NOT NULL,
  owner_id text NOT NULL,
  ticketing_revision integer NOT NULL,
  discount_revision integer NOT NULL,
  selection jsonb NOT NULL CHECK(jsonb_typeof(selection)='array'),
  requested_code text NOT NULL,
  price jsonb NOT NULL CHECK(jsonb_typeof(price)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
  UNIQUE(id,event_id,owner_id),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_registrations(event_id,owner_id) ON DELETE CASCADE
);
CREATE TABLE event_order_prices (
  order_id text PRIMARY KEY,
  event_id text NOT NULL,
  owner_id text NOT NULL,
  quote_id text NOT NULL UNIQUE,
  price jsonb NOT NULL,
  CHECK((price->>'subtotal')::integer>=0 AND (price->>'discount')::integer>=0 AND (price->>'total')::integer>=0
    AND (price->>'subtotal')::integer=(price->>'discount')::integer+(price->>'total')::integer),
  FOREIGN KEY(order_id,event_id,owner_id) REFERENCES event_orders(id,event_id,owner_id) ON DELETE CASCADE,
  FOREIGN KEY(quote_id,event_id,owner_id) REFERENCES event_order_quotes(id,event_id,owner_id)
);
CREATE TABLE event_discount_redemptions (
  order_id text PRIMARY KEY REFERENCES event_order_prices(order_id) ON DELETE CASCADE,
  event_id text NOT NULL,
  owner_id text NOT NULL,
  offer_id text NOT NULL,
  state text NOT NULL CHECK(state IN ('reserved','consumed','released')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_registrations(event_id,owner_id) ON DELETE CASCADE
);
CREATE INDEX event_discount_usage ON event_discount_redemptions(event_id,offer_id,state);
CREATE INDEX event_order_quotes_expiry ON event_order_quotes(expires_at);
CREATE TRIGGER event_discount_settings_owner BEFORE INSERT OR UPDATE ON event_discount_settings FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_discount_settings_active BEFORE INSERT OR UPDATE ON event_discount_settings FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();
CREATE TRIGGER event_order_quotes_owner BEFORE INSERT ON event_order_quotes FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_order_quotes_active BEFORE INSERT ON event_order_quotes FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();

CREATE FUNCTION irsal_discount_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Saved order pricing cannot change.' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_order_quotes_immutable BEFORE UPDATE ON event_order_quotes FOR EACH ROW EXECUTE FUNCTION irsal_discount_immutable();
CREATE TRIGGER event_order_prices_immutable BEFORE UPDATE ON event_order_prices FOR EACH ROW EXECUTE FUNCTION irsal_discount_immutable();

CREATE FUNCTION irsal_save_event_discounts(event_key text,owner_key text,expected_revision integer,config jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r event_registrations%ROWTYPE; d event_discount_settings%ROWTYPE; offer jsonb; ticket_id text; used integer;
BEGIN
  SELECT * INTO r FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM campaigns c JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id
    WHERE c.id=event_key AND c.owner_id=owner_key AND NOT COALESCE((c.payload->>'archived')::boolean,false) AND g.archived=0 FOR SHARE OF c,g;
  IF NOT FOUND THEN RAISE EXCEPTION 'An active event and organization are required.' USING ERRCODE='42501'; END IF;
  IF config->>'currency' IS DISTINCT FROM COALESCE(r.ticketing->>'currency','cad') THEN RAISE EXCEPTION 'The event currency changed. Review discounts again.' USING ERRCODE='P0001'; END IF;
  SELECT * INTO d FROM event_discount_settings WHERE event_id=event_key;
  IF COALESCE(d.revision,0)<>expected_revision THEN
    IF d.settings=config THEN RETURN; END IF;
    RAISE EXCEPTION 'Discount settings changed. Reload before saving.' USING ERRCODE='P0001';
  END IF;
  FOR offer IN SELECT value FROM jsonb_array_elements(config->'offers') LOOP
    FOR ticket_id IN SELECT jsonb_array_elements_text(offer->'ticketIds') LOOP
      IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r.ticketing->'tickets') t WHERE t->>'id'=ticket_id) THEN
        RAISE EXCEPTION 'A scoped ticket is unavailable. Review discount settings.' USING ERRCODE='P0001';
      END IF;
    END LOOP;
    SELECT count(*) INTO used FROM event_discount_redemptions WHERE event_id=event_key AND offer_id=offer->>'id' AND state<>'released';
    IF offer->>'maxUses' IS NOT NULL AND (offer->>'maxUses')::integer<used THEN RAISE EXCEPTION 'Maximum uses cannot be below existing reserved and consumed uses.' USING ERRCODE='P0001'; END IF;
  END LOOP;
  INSERT INTO event_discount_settings(event_id,owner_id,settings) VALUES(event_key,owner_key,config)
    ON CONFLICT(event_id) DO UPDATE SET settings=excluded.settings,revision=event_discount_settings.revision+1,updated_at=now();
END $$;

CREATE FUNCTION irsal_calculate_order_price(event_key text,chosen jsonb,code text,access_code text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r event_registrations%ROWTYPE; d event_discount_settings%ROWTYPE; item jsonb; ticket jsonb; offer jsonb;
  subtotal integer:=0; eligible integer; eligible_quantity integer; saving integer; best integer:=0; quantity integer:=0; used integer;
  selected jsonb; code_found boolean:=false;
BEGIN
  SELECT * INTO r FROM event_registrations WHERE event_id=event_key;
  IF NOT FOUND OR r.state<>'open' OR (r.snapshot->>'endsAt')::timestamptz<=now() OR (r.ticketing->>'endsAt')::timestamptz<=now()
    OR (r.ticketing->>'opensAt')::timestamptz>now() OR (r.ticketing->>'closesAt')::timestamptz<=now() THEN
    RAISE EXCEPTION 'Registration is closed.' USING ERRCODE='P0001'; END IF;
  PERFORM 1 FROM campaigns c JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id
    WHERE c.id=event_key AND c.owner_id=r.owner_id AND NOT COALESCE((c.payload->>'archived')::boolean,false) AND g.archived=0 FOR SHARE OF c,g;
  IF NOT FOUND THEN RAISE EXCEPTION 'An active event and organization are required.' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(chosen)<>'array' OR jsonb_array_length(chosen) NOT BETWEEN 1 AND 10 OR
    (SELECT count(DISTINCT COALESCE(i->>'ticketId','')) FROM jsonb_array_elements(chosen) i)<>jsonb_array_length(chosen) THEN
    RAISE EXCEPTION 'Invalid ticket selection.' USING ERRCODE='23514'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(chosen) LOOP
    SELECT value INTO ticket FROM jsonb_array_elements(COALESCE(r.ticketing->'tickets','[]'::jsonb)) t WHERE t->>'id'=item->>'ticketId';
    IF (item->>'quantity')::integer NOT BETWEEN 1 AND 10 OR
      (ticket IS NULL AND (item->>'ticketId' IS NOT NULL OR jsonb_array_length(COALESCE(r.ticketing->'tickets','[]'::jsonb))>0)) OR
      (ticket IS NOT NULL AND ((item->>'quantity')::integer<COALESCE((ticket->>'minPerOrder')::integer,1) OR
       (item->>'quantity')::integer>COALESCE((ticket->>'maxPerOrder')::integer,10) OR
       (ticket->>'opensAt')::timestamptz>now() OR (ticket->>'closesAt')::timestamptz<=now() OR
       (COALESCE((ticket->>'hidden')::boolean,false) AND lower(ticket->>'accessCode')<>lower(access_code)))) THEN
      RAISE EXCEPTION 'Ticket selection or availability changed.' USING ERRCODE='P0001'; END IF;
    quantity:=quantity+(item->>'quantity')::integer;
    subtotal:=subtotal+COALESCE((ticket->>'price')::integer,0)*(item->>'quantity')::integer;
  END LOOP;
  IF quantity>10 THEN RAISE EXCEPTION 'Reserve up to ten tickets.' USING ERRCODE='23514'; END IF;
  SELECT * INTO d FROM event_discount_settings WHERE event_id=event_key;
  IF d.event_id IS NOT NULL AND d.settings->>'currency' IS DISTINCT FROM COALESCE(r.ticketing->>'currency','cad') THEN
    RAISE EXCEPTION 'The organizer must review discounts after changing currency.' USING ERRCODE='P0001'; END IF;
  FOR offer IN SELECT value FROM jsonb_array_elements(COALESCE(d.settings->'offers','[]'::jsonb)) LOOP
    IF offer->>'kind'='code' AND upper(offer->>'code')=upper(code) AND code<>'' THEN code_found:=true;
    ELSIF offer->>'kind'<>'quantity' THEN CONTINUE; END IF;
    IF NOT COALESCE((offer->>'enabled')::boolean,false) OR (offer->>'opensAt')::timestamptz>now() OR (offer->>'closesAt')::timestamptz<=now() THEN
      IF offer->>'kind'='code' THEN RAISE EXCEPTION 'This discount code is unavailable.' USING ERRCODE='P0001'; END IF;
      CONTINUE;
    END IF;
    SELECT count(*) INTO used FROM event_discount_redemptions WHERE event_id=event_key AND offer_id=offer->>'id' AND state<>'released';
    IF offer->>'maxUses' IS NOT NULL AND used>=(offer->>'maxUses')::integer THEN
      IF offer->>'kind'='code' THEN RAISE EXCEPTION 'This discount code is unavailable.' USING ERRCODE='P0001'; END IF;
      CONTINUE;
    END IF;
    eligible:=0; eligible_quantity:=0;
    FOR item IN SELECT value FROM jsonb_array_elements(chosen) LOOP
      IF jsonb_array_length(offer->'ticketIds')=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(offer->'ticketIds') ids WHERE ids=item->>'ticketId') THEN
        SELECT value INTO ticket FROM jsonb_array_elements(COALESCE(r.ticketing->'tickets','[]'::jsonb)) t WHERE t->>'id'=item->>'ticketId';
        eligible:=eligible+COALESCE((ticket->>'price')::integer,0)*(item->>'quantity')::integer;
        eligible_quantity:=eligible_quantity+(item->>'quantity')::integer;
      END IF;
    END LOOP;
    IF eligible=0 OR (offer->>'kind'='quantity' AND eligible_quantity<(offer->>'minimumQuantity')::integer) THEN
      IF offer->>'kind'='code' THEN RAISE EXCEPTION 'This code does not apply to the selected tickets.' USING ERRCODE='P0001'; END IF;
      CONTINUE;
    END IF;
    saving:=CASE WHEN offer#>>'{reduction,kind}'='fixed' THEN LEAST(eligible,(offer#>>'{reduction,amount}')::integer)
      ELSE (eligible::bigint*(offer#>>'{reduction,basisPoints}')::integer/10000)::integer END;
    IF saving>best THEN best:=saving; selected:=offer; END IF;
  END LOOP;
  IF code<>'' AND NOT code_found THEN RAISE EXCEPTION 'This discount code is unavailable.' USING ERRCODE='P0001'; END IF;
  RETURN jsonb_build_object('subtotal',subtotal,'discount',best,'total',subtotal-best,'currency',COALESCE(r.ticketing->>'currency','cad'),
    'offerId',selected->>'id','label',COALESCE(selected->>'name',''),'code',COALESCE(selected->>'code',''));
END $$;

CREATE FUNCTION irsal_create_order_quote(event_key text,chosen jsonb,code text,access_code text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r event_registrations%ROWTYPE; price jsonb; result event_order_quotes%ROWTYPE; normalized jsonb;
BEGIN
  SELECT * INTO r FROM event_registrations WHERE event_id=event_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  DELETE FROM event_order_quotes q WHERE q.event_id=event_key AND q.expires_at<now()-interval '1 day' AND NOT EXISTS(SELECT 1 FROM event_order_prices p WHERE p.quote_id=q.id);
  SELECT jsonb_agg(i ORDER BY COALESCE(i->>'ticketId','')) INTO normalized FROM jsonb_array_elements(chosen) i;
  price:=irsal_calculate_order_price(event_key,normalized,code,access_code);
  INSERT INTO event_order_quotes(id,event_id,owner_id,ticketing_revision,discount_revision,selection,requested_code,price)
    VALUES(gen_random_uuid()::text,event_key,r.owner_id,r.ticketing_revision,
      COALESCE((SELECT revision FROM event_discount_settings WHERE event_id=event_key),0),normalized,code,price) RETURNING * INTO result;
  RETURN price||jsonb_build_object('id',result.id,'ticketingRevision',result.ticketing_revision,'discountRevision',result.discount_revision,'expiresAt',result.expires_at);
END $$;

CREATE FUNCTION irsal_prepare_quoted_order(event_key text,owner_key text,config_revision integer,order_key text,payment_key text,buyer_name text,buyer_email text,request_key text,request_digest text,manage_digest text,source_tag text,items jsonb,account_key text,payment_mode text,accepted_total integer,accepted_currency text,quote_key text,code text,access_code text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r event_registrations%ROWTYPE; previous event_orders%ROWTYPE; quote event_order_quotes%ROWTYPE; normalized jsonb; actual jsonb;
  item jsonb; ticket jsonb; used integer; held integer; quantity integer:=0; position integer:=0; returned_id text;
BEGIN
  SELECT * INTO r FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO previous FROM event_orders WHERE event_id=event_key AND request_id=request_key;
  IF FOUND THEN
    IF previous.request_hash<>request_digest THEN RAISE EXCEPTION 'This order attempt changed.' USING ERRCODE='P0001'; END IF;
    RETURN previous.id;
  END IF;
  SELECT * INTO quote FROM event_order_quotes WHERE id=quote_key AND event_id=event_key AND owner_id=owner_key FOR UPDATE;
  SELECT jsonb_agg(jsonb_build_object('ticketId',i->'ticketId','quantity',i->'quantity') ORDER BY COALESCE(i->>'ticketId','')) INTO normalized FROM jsonb_array_elements(items) i;
  IF quote.id IS NULL OR quote.expires_at<=now() OR quote.ticketing_revision<>r.ticketing_revision OR r.ticketing_revision<>config_revision OR
    quote.discount_revision<>COALESCE((SELECT revision FROM event_discount_settings WHERE event_id=event_key),0) OR
    quote.selection IS DISTINCT FROM normalized OR quote.requested_code IS DISTINCT FROM code OR
    EXISTS(SELECT 1 FROM event_order_prices WHERE quote_id=quote_key) THEN
    RAISE EXCEPTION 'The ticket quote changed or expired. Review the total again.' USING ERRCODE='P0001'; END IF;
  actual:=irsal_calculate_order_price(event_key,normalized,code,access_code);
  IF actual IS DISTINCT FROM quote.price OR accepted_total IS DISTINCT FROM (actual->>'total')::integer OR accepted_currency IS DISTINCT FROM actual->>'currency' THEN
    RAISE EXCEPTION 'Review the current discounted total before ordering.' USING ERRCODE='P0001'; END IF;
  IF (actual->>'total')::integer>0 THEN
    returned_id:=irsal_prepare_paid_order(event_key,owner_key,config_revision,order_key,payment_key,buyer_name,buyer_email,request_key,request_digest,manage_digest,source_tag,items,account_key,payment_mode,(actual->>'subtotal')::integer,accepted_currency);
    UPDATE event_payments SET amount=(actual->>'total')::integer WHERE order_id=returned_id;
    INSERT INTO event_order_prices(order_id,event_id,owner_id,quote_id,price) VALUES(returned_id,event_key,owner_key,quote_key,actual);
  ELSIF (actual->>'subtotal')::integer=0 THEN
    returned_id:=irsal_create_free_order(event_key,owner_key,config_revision,order_key,buyer_name,buyer_email,request_key,request_digest,manage_digest,source_tag,items);
    INSERT INTO event_order_prices(order_id,event_id,owner_id,quote_id,price) VALUES(returned_id,event_key,owner_key,quote_key,actual);
  ELSE
    -- A zero-price quote authorizes complimentary admission, never a fabricated payment.
    IF EXISTS(SELECT 1 FROM event_guests WHERE event_id=event_key AND lower(email)=lower(buyer_email) AND status<>'cancelled') OR
      EXISTS(SELECT 1 FROM event_orders o JOIN event_payments p ON p.order_id=o.id WHERE o.event_id=event_key AND lower(o.email)=lower(buyer_email) AND p.state IN ('creating','open','processing')) THEN
      RAISE EXCEPTION 'An active order already uses this email.' USING ERRCODE='P0001'; END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
      SELECT value INTO ticket FROM jsonb_array_elements(r.ticketing->'tickets') t WHERE t->>'id'=item->>'ticketId';
      IF ticket IS NULL OR (item->>'price')::integer IS DISTINCT FROM COALESCE((ticket->>'price')::integer,0) OR
        jsonb_array_length(item->'admissions')<>(item->>'quantity')::integer THEN RAISE EXCEPTION 'Ticket pricing or attendee details changed.' USING ERRCODE='P0001'; END IF;
      quantity:=quantity+(item->>'quantity')::integer;
      SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=event_key AND ticket_id=item->>'ticketId' AND status='going';
      SELECT COALESCE(sum(h.quantity),0) INTO held FROM event_payment_holds h WHERE event_id=event_key AND ticket_id=item->>'ticketId';
      IF ticket->>'capacity' IS NOT NULL AND used+held+(item->>'quantity')::integer>(ticket->>'capacity')::integer THEN RAISE EXCEPTION 'These tickets are no longer available.' USING ERRCODE='P0001'; END IF;
    END LOOP;
    SELECT COALESCE(sum(h.quantity),0) INTO held FROM event_payment_holds h WHERE event_id=event_key;
    IF r.capacity IS NOT NULL AND r.registered+held+quantity>r.capacity THEN RAISE EXCEPTION 'There are not enough available places.' USING ERRCODE='P0001'; END IF;
    INSERT INTO event_orders(id,event_id,owner_id,name,email,request_id,request_hash,manage_hash) VALUES(order_key,event_key,owner_key,buyer_name,buyer_email,request_key,request_digest,manage_digest);
    INSERT INTO event_order_prices(order_id,event_id,owner_id,quote_id,price) VALUES(order_key,event_key,owner_key,quote_key,actual);
    FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
      INSERT INTO event_guests(id,event_id,owner_id,order_id,order_line,name,email,party_size,status,source,ticket_id,ticket_name,answers,admissions,tracking_source,ticketing_revision)
      VALUES(item->>'id',event_key,owner_key,order_key,position,buyer_name,buyer_email,(item->>'quantity')::integer,'going','rsvp',item->>'ticketId',item->>'ticketName',item->'answers',item->'admissions',source_tag,config_revision);
      position:=position+1;
    END LOOP;
    returned_id:=order_key;
  END IF;
  IF actual->>'offerId' IS NOT NULL THEN
    INSERT INTO event_discount_redemptions(order_id,event_id,owner_id,offer_id,state) VALUES(returned_id,event_key,owner_key,actual->>'offerId',CASE WHEN (actual->>'total')::integer=0 THEN 'consumed' ELSE 'reserved' END);
  END IF;
  RETURN returned_id;
END $$;

CREATE OR REPLACE FUNCTION irsal_payment_inventory_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE held integer; used integer; cap integer; ticket jsonb; paid boolean:=false;
BEGIN
  PERFORM 1 FROM event_registrations WHERE event_id=NEW.event_id FOR UPDATE;
  IF TG_OP='INSERT' AND EXISTS(SELECT 1 FROM event_guests WHERE id=NEW.id OR (event_id=NEW.event_id AND request_id=NEW.request_id)) THEN RETURN NEW; END IF;
  SELECT EXISTS(SELECT 1 FROM event_payments WHERE order_id=NEW.order_id AND state='paid') OR EXISTS(SELECT 1 FROM event_order_prices op WHERE op.order_id=NEW.order_id AND op.event_id=NEW.event_id AND op.owner_id=NEW.owner_id AND (op.price->>'total')::integer=0 AND (op.price->>'subtotal')::integer>0) INTO paid;
  IF NEW.email<>'' AND NEW.status<>'cancelled' AND EXISTS(
    SELECT 1 FROM event_payment_holds h JOIN event_payments p ON p.id=h.payment_id JOIN event_orders o ON o.id=p.order_id
    WHERE h.event_id=NEW.event_id AND lower(o.email)=lower(NEW.email) AND (NEW.order_id IS NULL OR o.id<>NEW.order_id)
  ) THEN RAISE EXCEPTION 'A checkout already reserves tickets for this email.' USING ERRCODE='P0001'; END IF;
  SELECT capacity INTO cap FROM event_registrations WHERE event_id=NEW.event_id;
  SELECT value INTO ticket FROM event_registrations r,jsonb_array_elements(COALESCE(r.ticketing->'tickets','[]'::jsonb)) t WHERE r.event_id=NEW.event_id AND t->>'id'=NEW.ticket_id;
  IF TG_OP='INSERT' AND NEW.source='rsvp' AND COALESCE((ticket->>'price')::integer,0)>0 AND NOT paid THEN RAISE EXCEPTION 'Paid tickets require a confirmed payment.' USING ERRCODE='P0001'; END IF;
  IF NEW.status='going' THEN
    SELECT COALESCE(sum(quantity),0) INTO held FROM event_payment_holds WHERE event_id=NEW.event_id;
    SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=NEW.event_id AND status='going' AND id<>NEW.id;
    IF cap IS NOT NULL AND held+used+NEW.party_size>cap THEN
      IF TG_OP='INSERT' AND NEW.source='rsvp' AND NOT paid THEN NEW.status:='waitlist';
      ELSE RAISE EXCEPTION 'Places are reserved by another checkout.' USING ERRCODE='23514'; END IF;
    END IF;
    SELECT COALESCE(sum(quantity),0) INTO held FROM event_payment_holds WHERE event_id=NEW.event_id AND ticket_id=NEW.ticket_id;
    SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=NEW.event_id AND status='going' AND ticket_id=NEW.ticket_id AND id<>NEW.id;
    IF ticket->>'capacity' IS NOT NULL AND held+used+NEW.party_size>(ticket->>'capacity')::integer THEN
      IF TG_OP='INSERT' AND NEW.source='rsvp' AND NOT paid THEN NEW.status:='waitlist';
      ELSE RAISE EXCEPTION 'Tickets are reserved by another checkout.' USING ERRCODE='23514'; END IF;
    END IF;
  END IF;
  IF TG_OP='UPDATE' AND NEW.checked_in_count>OLD.checked_in_count AND EXISTS(
    SELECT 1 FROM event_payment_refunds f JOIN event_payments p ON p.id=f.payment_id WHERE p.order_id=NEW.order_id AND f.cancel_tickets AND f.state IN ('pending','unknown')
  ) THEN RAISE EXCEPTION 'A refund and ticket cancellation is pending. Check its status first.' USING ERRCODE='P0001'; END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION irsal_discount_payment_price_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.currency IS DISTINCT FROM OLD.currency OR NEW.account_id IS DISTINCT FROM OLD.account_id OR
    NEW.mode IS DISTINCT FROM OLD.mode OR NEW.owner_id IS DISTINCT FROM OLD.owner_id OR
    NEW.event_id IS DISTINCT FROM OLD.event_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id OR
    (NEW.amount IS DISTINCT FROM OLD.amount AND (OLD.state<>'creating' OR OLD.first_sent_at IS NOT NULL OR
      EXISTS(SELECT 1 FROM event_order_prices WHERE order_id=OLD.order_id))) THEN
    RAISE EXCEPTION 'The original payment price and destination cannot change.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_payment_discount_price BEFORE UPDATE ON event_payments FOR EACH ROW EXECUTE FUNCTION irsal_discount_payment_price_guard();

CREATE FUNCTION irsal_discount_payment_state() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  UPDATE event_discount_redemptions SET state=CASE WHEN NEW.state='paid' THEN 'consumed' WHEN NEW.state IN ('expired','failed') THEN 'released' ELSE state END
    WHERE order_id=NEW.order_id AND state='reserved';
  RETURN NEW;
END $$;
CREATE TRIGGER event_payment_discount_state AFTER UPDATE OF state ON event_payments FOR EACH ROW EXECUTE FUNCTION irsal_discount_payment_state();

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    GRANT SELECT,INSERT,UPDATE ON event_discount_settings,event_order_quotes,event_discount_redemptions TO irsal_runtime;
    GRANT DELETE ON event_order_quotes TO irsal_runtime;
    GRANT SELECT,INSERT ON event_order_prices TO irsal_runtime;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN
    GRANT SELECT,INSERT,UPDATE ON event_discount_settings,event_order_quotes,event_discount_redemptions TO irsal_local_runtime;
    GRANT DELETE ON event_order_quotes TO irsal_local_runtime;
    GRANT SELECT,INSERT ON event_order_prices TO irsal_local_runtime;
  END IF;
END $$;
