-- Direct charges belong to the organizer's Stripe account. Monetary receipts
-- outlive deletion of personal event/order data; they contain no buyer details.
CREATE TABLE event_payments (
  id text PRIMARY KEY,
  order_id text UNIQUE REFERENCES event_orders(id) ON DELETE SET NULL,
  event_id text NOT NULL,
  owner_id text NOT NULL,
  organization_id text NOT NULL,
  account_id text NOT NULL,
  mode text NOT NULL CHECK(mode IN ('test','live')),
  currency text NOT NULL,
  amount integer NOT NULL CHECK(amount>0),
  refunded integer NOT NULL DEFAULT 0 CHECK(refunded>=0 AND refunded<=amount),
  provider_pending integer NOT NULL DEFAULT 0 CHECK(provider_pending>=0 AND provider_pending<=amount),
  revision integer NOT NULL DEFAULT 1,
  state text NOT NULL DEFAULT 'creating' CHECK(state IN ('creating','open','processing','paid','expired','failed')),
  fulfilled boolean NOT NULL DEFAULT false,
  session_id text UNIQUE,
  session_url text,
  intent_id text,
  charge_id text,
  refund_policy text NOT NULL,
  expires_at timestamptz NOT NULL,
  first_sent_at timestamptz,
  checked_at timestamptz,
  attention text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_payments_reconcile ON event_payments(state,checked_at,created_at);
CREATE INDEX event_payments_owner ON event_payments(owner_id,event_id,created_at);
CREATE INDEX event_payments_intent ON event_payments(account_id,intent_id);
CREATE TABLE event_payment_payloads (
  payment_id text PRIMARY KEY REFERENCES event_payments(id),
  order_id text NOT NULL REFERENCES event_orders(id) ON DELETE CASCADE,
  items jsonb NOT NULL,
  title text NOT NULL,
  source_tag text NOT NULL,
  checkout_body text
);
CREATE TABLE event_payment_holds (
  payment_id text NOT NULL REFERENCES event_payments(id),
  event_id text NOT NULL REFERENCES event_registrations(event_id) ON DELETE CASCADE,
  ticket_id text NOT NULL,
  quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10),
  PRIMARY KEY(payment_id,ticket_id)
);
CREATE INDEX event_payment_holds_event ON event_payment_holds(event_id,ticket_id);
CREATE TABLE event_payment_refunds (
  id text PRIMARY KEY,
  payment_id text NOT NULL REFERENCES event_payments(id),
  request_hash text NOT NULL,
  amount integer NOT NULL CHECK(amount>0),
  cancel_tickets boolean NOT NULL,
  reason text NOT NULL CHECK(reason IN ('requested_by_customer','duplicate','fraudulent')),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','succeeded','failed','unknown')),
  stripe_id text UNIQUE,
  first_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_payment_refunds_payment ON event_payment_refunds(payment_id,created_at);
CREATE TABLE event_payment_webhooks (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  mode text NOT NULL,
  kind text NOT NULL,
  object_id text NOT NULL,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION irsal_payment_inventory_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE held integer; used integer; cap integer; ticket jsonb; paid boolean:=false;
BEGIN
  PERFORM 1 FROM event_registrations WHERE event_id=NEW.event_id FOR UPDATE;
  IF TG_OP='INSERT' AND EXISTS(SELECT 1 FROM event_guests WHERE id=NEW.id OR (event_id=NEW.event_id AND request_id=NEW.request_id)) THEN RETURN NEW; END IF;
  SELECT EXISTS(SELECT 1 FROM event_payments WHERE order_id=NEW.order_id AND state='paid') INTO paid;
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
CREATE TRIGGER event_guests_payment_inventory BEFORE INSERT OR UPDATE ON event_guests FOR EACH ROW EXECUTE FUNCTION irsal_payment_inventory_guard();
CREATE FUNCTION irsal_payment_settings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE h record; used integer; ticket jsonb; held integer;
BEGIN
  IF NEW.ticketing->>'currency' IS DISTINCT FROM OLD.ticketing->>'currency' AND EXISTS(SELECT 1 FROM event_payments WHERE event_id=NEW.event_id AND state NOT IN ('expired','failed')) THEN RAISE EXCEPTION 'Keep the event currency after checkout begins. Create a separate event for another currency.' USING ERRCODE='P0001'; END IF;
  SELECT COALESCE(sum(quantity),0) INTO held FROM event_payment_holds WHERE event_id=NEW.event_id;
  IF NEW.capacity IS NOT NULL AND NEW.registered+held>NEW.capacity THEN RAISE EXCEPTION 'Capacity includes places held in checkout.' USING ERRCODE='P0001'; END IF;
  FOR h IN SELECT ticket_id,sum(quantity)::integer AS quantity FROM event_payment_holds WHERE event_id=NEW.event_id GROUP BY ticket_id LOOP
    SELECT value INTO ticket FROM jsonb_array_elements(COALESCE(NEW.ticketing->'tickets','[]'::jsonb)) t WHERE t->>'id'=h.ticket_id;
    IF ticket IS NULL THEN RAISE EXCEPTION 'Tickets held in checkout cannot be deleted.' USING ERRCODE='P0001'; END IF;
    SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=NEW.event_id AND ticket_id=h.ticket_id AND status='going';
    IF ticket->>'capacity' IS NOT NULL AND used+h.quantity>(ticket->>'capacity')::integer THEN RAISE EXCEPTION 'Ticket capacity includes places held in checkout.' USING ERRCODE='P0001'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER event_registrations_payment_settings BEFORE UPDATE OF ticketing,capacity,registered ON event_registrations FOR EACH ROW EXECUTE FUNCTION irsal_payment_settings_guard();
CREATE FUNCTION irsal_payment_event_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR (COALESCE((NEW.payload->>'archived')::boolean,false) AND NOT COALESCE((OLD.payload->>'archived')::boolean,false)) OR NEW.group_id IS DISTINCT FROM OLD.group_id THEN
    IF EXISTS(SELECT 1 FROM event_payment_holds WHERE event_id=OLD.id) OR EXISTS(SELECT 1 FROM event_payments p JOIN event_payment_refunds f ON f.payment_id=p.id WHERE p.event_id=OLD.id AND f.state IN ('pending','unknown')) THEN
      RAISE EXCEPTION 'A checkout or refund is still pending. Reconcile payments before moving, archiving or deleting this event.' USING ERRCODE='P0001';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER campaigns_payment_guard BEFORE UPDATE OR DELETE ON campaigns FOR EACH ROW EXECUTE FUNCTION irsal_payment_event_guard();

CREATE FUNCTION irsal_prepare_paid_order(event_key text,owner_key text,config_revision integer,order_key text,payment_key text,buyer_name text,buyer_email text,request_key text,request_digest text,manage_digest text,source_tag text,items jsonb,account_key text,payment_mode text,accepted_total integer,accepted_currency text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r event_registrations%ROWTYPE; previous event_orders%ROWTYPE; org_key text; item jsonb; ticket jsonb; total integer:=0; quantity integer:=0; used integer; held integer;
BEGIN
  SELECT * INTO r FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO previous FROM event_orders WHERE event_id=event_key AND request_id=request_key;
  IF FOUND THEN
    IF previous.request_hash<>request_digest THEN RAISE EXCEPTION 'This order attempt changed.' USING ERRCODE='P0001'; END IF;
    RETURN previous.id;
  END IF;
  SELECT group_id INTO org_key FROM campaigns WHERE id=event_key AND owner_id=owner_key;
  PERFORM 1 FROM organizer_payment_accounts WHERE organization_id=org_key AND owner_id=owner_key AND account_id=account_key AND mode=payment_mode AND state='connected' AND charges_enabled AND payouts_enabled AND details_submitted FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The organizer cannot accept payments yet.' USING ERRCODE='P0001'; END IF;
  IF r.state<>'open' OR (r.snapshot->>'endsAt')::timestamptz<=now() OR (r.ticketing->>'endsAt')::timestamptz<=now() OR (r.ticketing->>'opensAt')::timestamptz>now() OR (r.ticketing->>'closesAt')::timestamptz<=now() THEN RAISE EXCEPTION 'Registration is closed.' USING ERRCODE='P0001'; END IF;
  IF r.ticketing_revision<>config_revision THEN RAISE EXCEPTION 'Ticket settings changed. Refresh before paying.' USING ERRCODE='P0001'; END IF;
  IF jsonb_typeof(items)<>'array' OR jsonb_array_length(items) NOT BETWEEN 1 AND 10 OR (SELECT count(DISTINCT i->>'ticketId') FROM jsonb_array_elements(items) i)<>jsonb_array_length(items) THEN RAISE EXCEPTION 'Invalid order items.' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM event_guests WHERE event_id=event_key AND lower(email)=lower(buyer_email) AND status<>'cancelled') OR EXISTS(SELECT 1 FROM event_payments p JOIN event_orders o ON o.id=p.order_id WHERE p.event_id=event_key AND lower(o.email)=lower(buyer_email) AND p.state IN ('creating','open','processing')) THEN RAISE EXCEPTION 'An active order or checkout already uses this email.' USING ERRCODE='P0001'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
    SELECT value INTO ticket FROM jsonb_array_elements(r.ticketing->'tickets') t WHERE t->>'id'=item->>'ticketId';
    IF ticket IS NULL OR (item->>'quantity')::integer NOT BETWEEN 1 AND 10 OR (item->>'quantity')::integer<(ticket->>'minPerOrder')::integer OR (item->>'quantity')::integer>(ticket->>'maxPerOrder')::integer OR (ticket->>'opensAt')::timestamptz>now() OR (ticket->>'closesAt')::timestamptz<=now() OR jsonb_array_length(item->'admissions')<>(item->>'quantity')::integer OR (item->>'price')::integer IS DISTINCT FROM COALESCE((ticket->>'price')::integer,0) THEN RAISE EXCEPTION 'Ticket price, quantity or availability changed.' USING ERRCODE='P0001'; END IF;
    total:=total+(item->>'price')::integer*(item->>'quantity')::integer;
    quantity:=quantity+(item->>'quantity')::integer;
    SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=event_key AND ticket_id=item->>'ticketId' AND status='going';
    SELECT COALESCE(sum(h.quantity),0) INTO held FROM event_payment_holds h WHERE event_id=event_key AND ticket_id=item->>'ticketId';
    IF ticket->>'capacity' IS NOT NULL AND used+held+(item->>'quantity')::integer>(ticket->>'capacity')::integer THEN RAISE EXCEPTION 'These tickets are no longer available. Refresh your selection.' USING ERRCODE='P0001'; END IF;
  END LOOP;
  SELECT COALESCE(sum(h.quantity),0) INTO held FROM event_payment_holds h WHERE event_id=event_key;
  IF quantity>10 OR (r.capacity IS NOT NULL AND r.registered+held+quantity>r.capacity) THEN RAISE EXCEPTION 'There are not enough available places.' USING ERRCODE='P0001'; END IF;
  IF total<=0 OR accepted_total IS DISTINCT FROM total OR accepted_currency IS DISTINCT FROM r.ticketing->>'currency' THEN RAISE EXCEPTION 'Review the current total before paying.' USING ERRCODE='P0001'; END IF;
  INSERT INTO event_orders(id,event_id,owner_id,name,email,request_id,request_hash,manage_hash) VALUES(order_key,event_key,owner_key,buyer_name,buyer_email,request_key,request_digest,manage_digest);
  INSERT INTO event_payments(id,order_id,event_id,owner_id,organization_id,account_id,mode,currency,amount,refund_policy,expires_at) VALUES(payment_key,order_key,event_key,owner_key,org_key,account_key,payment_mode,accepted_currency,total,COALESCE(r.ticketing->>'refundPolicy','contact_host'),now()+interval '1 hour');
  INSERT INTO event_payment_payloads(payment_id,order_id,items,title,source_tag) VALUES(payment_key,order_key,items,COALESCE(r.snapshot->>'title','Event tickets'),source_tag);
  INSERT INTO event_payment_holds(payment_id,event_id,ticket_id,quantity) SELECT payment_key,event_key,i->>'ticketId',(i->>'quantity')::integer FROM jsonb_array_elements(items) i;
  RETURN order_key;
END $$;

CREATE FUNCTION irsal_apply_payment(payment_key text,expected_revision integer,session_key text,next_state text,intent_key text,charge_key text,refund_total integer,pending_total integer) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE p event_payments%ROWTYPE; o event_orders%ROWTYPE; d event_payment_payloads%ROWTYPE; r event_registrations%ROWTYPE; item jsonb; position integer:=0;
BEGIN
  SELECT event_id INTO p.event_id FROM event_payments WHERE id=payment_key;
  SELECT * INTO r FROM event_registrations WHERE event_id=p.event_id FOR UPDATE;
  SELECT * INTO p FROM event_payments WHERE id=payment_key FOR UPDATE;
  IF NOT FOUND OR (p.session_id IS NOT NULL AND p.session_id<>session_key) THEN RAISE EXCEPTION 'Payment identity changed.' USING ERRCODE='P0001'; END IF;
  IF p.revision<>expected_revision THEN RETURN false; END IF;
  IF next_state NOT IN ('open','processing','paid','expired','failed') OR (p.state='paid' AND next_state<>'paid') OR (p.state IN ('expired','failed') AND next_state NOT IN ('expired','failed')) THEN RETURN false; END IF;
  IF p.intent_id IS NOT NULL AND intent_key IS NOT NULL AND p.intent_id<>intent_key THEN RAISE EXCEPTION 'Payment intent changed.' USING ERRCODE='P0001'; END IF;
  IF refund_total<0 OR pending_total<0 OR refund_total+pending_total>p.amount THEN RAISE EXCEPTION 'Invalid refund total.' USING ERRCODE='23514'; END IF;
  UPDATE event_payments SET session_id=COALESCE(session_id,session_key),intent_id=COALESCE(intent_id,intent_key),charge_id=COALESCE(charge_id,charge_key),state=next_state,refunded=refund_total,provider_pending=pending_total,checked_at=now(),updated_at=now(),revision=revision+CASE WHEN state IS DISTINCT FROM next_state OR refunded IS DISTINCT FROM refund_total OR provider_pending IS DISTINCT FROM pending_total OR intent_id IS DISTINCT FROM COALESCE(intent_id,intent_key) THEN 1 ELSE 0 END,session_url=CASE WHEN next_state='open' THEN session_url ELSE NULL END,attention='' WHERE id=payment_key;
  IF next_state IN ('expired','failed') THEN DELETE FROM event_payment_holds WHERE payment_id=payment_key; END IF;
  IF next_state='paid' AND NOT p.fulfilled THEN
    IF refund_total=p.amount THEN
      DELETE FROM event_payment_holds WHERE payment_id=payment_key;
      UPDATE event_payments SET fulfilled=true WHERE id=payment_key;
      RETURN true;
    END IF;
    SELECT * INTO o FROM event_orders WHERE id=p.order_id;
    SELECT * INTO d FROM event_payment_payloads WHERE payment_id=p.id;
    IF o.id IS NULL OR d.payment_id IS NULL OR NOT EXISTS(SELECT 1 FROM studio_users WHERE id=p.owner_id AND enabled=1) OR NOT EXISTS(SELECT 1 FROM campaigns WHERE id=p.event_id AND COALESCE((payload->>'archived')::boolean,false)=false) THEN
      IF refund_total=p.amount THEN DELETE FROM event_payment_holds WHERE payment_id=payment_key; END IF;
      UPDATE event_payments SET attention='Payment received but admission is unavailable. Reconcile or refund this payment in the organizer’s Stripe account.' WHERE id=payment_key;
      RETURN true;
    END IF;
    DELETE FROM event_payment_holds WHERE payment_id=payment_key;
    FOR item IN SELECT value FROM jsonb_array_elements(d.items) LOOP
      INSERT INTO event_guests(id,event_id,owner_id,order_id,order_line,name,email,party_size,status,source,ticket_id,ticket_name,answers,admissions,tracking_source,ticketing_revision)
      VALUES(item->>'id',p.event_id,p.owner_id,o.id,position,o.name,o.email,(item->>'quantity')::integer,'going','rsvp',item->>'ticketId',item->>'ticketName',item->'answers',item->'admissions',d.source_tag,r.ticketing_revision);
      position:=position+1;
    END LOOP;
    UPDATE event_payments SET fulfilled=true WHERE id=payment_key;
  END IF;
  RETURN true;
END $$;

CREATE FUNCTION irsal_prepare_refund(payment_key text,owner_key text,expected_revision integer,refund_key text,digest text,refund_amount integer,cancel_admissions boolean,refund_reason text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE p event_payments%ROWTYPE; f event_payment_refunds%ROWTYPE;
BEGIN
  SELECT event_id INTO p.event_id FROM event_payments WHERE id=payment_key AND owner_id=owner_key;
  PERFORM 1 FROM event_registrations WHERE event_id=p.event_id FOR UPDATE;
  SELECT * INTO p FROM event_payments WHERE id=payment_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO f FROM event_payment_refunds WHERE id=refund_key;
  IF FOUND THEN
    IF f.payment_id<>p.id OR f.request_hash<>digest THEN RAISE EXCEPTION 'This refund attempt changed.' USING ERRCODE='P0001'; END IF;
    RETURN f.id;
  END IF;
  IF p.revision<>expected_revision OR p.state<>'paid' OR p.intent_id IS NULL OR refund_amount<=0 OR refund_amount>p.amount-p.provider_pending-GREATEST(p.refunded,(SELECT COALESCE(sum(amount),0) FROM event_payment_refunds WHERE payment_id=p.id AND state='succeeded')) OR EXISTS(SELECT 1 FROM event_payment_refunds WHERE payment_id=p.id AND state IN ('pending','unknown')) THEN RAISE EXCEPTION 'The refundable balance changed or a refund is pending. Refresh the order.' USING ERRCODE='P0001'; END IF;
  IF cancel_admissions AND (refund_amount<>p.amount-p.refunded OR EXISTS(SELECT 1 FROM event_guests WHERE order_id=p.order_id AND checked_in_count>0)) THEN RAISE EXCEPTION 'Only a full remaining refund can cancel tickets before admission.' USING ERRCODE='P0001'; END IF;
  INSERT INTO event_payment_refunds(id,payment_id,request_hash,amount,cancel_tickets,reason) VALUES(refund_key,p.id,digest,refund_amount,cancel_admissions,refund_reason);
  UPDATE event_payments SET revision=revision+1,updated_at=now() WHERE id=p.id;
  RETURN refund_key;
END $$;
CREATE FUNCTION irsal_apply_refund(refund_key text,stripe_key text,next_state text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE f event_payment_refunds%ROWTYPE; p event_payments%ROWTYPE;
BEGIN
  SELECT ep.* INTO p FROM event_payments ep JOIN event_payment_refunds ef ON ef.payment_id=ep.id WHERE ef.id=refund_key;
  PERFORM 1 FROM event_registrations WHERE event_id=p.event_id FOR UPDATE;
  SELECT * INTO p FROM event_payments WHERE id=p.id FOR UPDATE;
  SELECT * INTO f FROM event_payment_refunds WHERE id=refund_key FOR UPDATE;
  IF NOT FOUND OR (f.stripe_id IS NOT NULL AND f.stripe_id<>stripe_key) THEN RAISE EXCEPTION 'Refund identity changed.' USING ERRCODE='P0001'; END IF;
  IF (f.state=next_state AND f.stripe_id IS NOT DISTINCT FROM stripe_key) OR f.state='failed' OR (f.state='succeeded' AND next_state IN ('pending','unknown')) THEN RETURN; END IF;
  IF next_state NOT IN ('pending','succeeded','failed','unknown') THEN RAISE EXCEPTION 'Invalid refund state.' USING ERRCODE='23514'; END IF;
  UPDATE event_payment_refunds SET stripe_id=COALESCE(stripe_id,stripe_key),state=next_state,updated_at=now() WHERE id=refund_key;
  UPDATE event_payments SET revision=revision+1,updated_at=now() WHERE id=p.id;
  -- Never infer aggregate refunded money from an HTTP response: charge
  -- reconciliation supplies the authoritative amount, including Dashboard refunds.
  IF next_state='succeeded' AND f.cancel_tickets THEN
    IF NOT EXISTS(SELECT 1 FROM studio_users WHERE id=p.owner_id AND enabled=1) OR NOT EXISTS(SELECT 1 FROM campaigns WHERE id=p.event_id AND COALESCE((payload->>'archived')::boolean,false)=false) THEN
      UPDATE event_payments SET attention='Refund confirmed. Admission records are unavailable for cancellation.' WHERE id=p.id;
      RETURN;
    END IF;
    IF EXISTS(SELECT 1 FROM event_guests WHERE order_id=p.order_id AND checked_in_count>0) THEN RAISE EXCEPTION 'Admission changed while cancellation was pending.' USING ERRCODE='P0001'; END IF;
    UPDATE event_guests SET status='cancelled',revision=revision+1,updated_at=now() WHERE order_id=p.order_id AND status<>'cancelled';
  END IF;
END $$;

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON event_payments,event_payment_payloads,event_payment_holds,event_payment_refunds,event_payment_webhooks TO irsal_runtime; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON event_payments,event_payment_payloads,event_payment_holds,event_payment_refunds,event_payment_webhooks TO irsal_local_runtime; END IF;
END $$;

-- Extend existing inventory functions without rewriting applied migrations.

CREATE OR REPLACE FUNCTION irsal_event_guest_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  registration event_registrations%ROWTYPE;
  event_key text;
  before_seats integer := 0;
  after_seats integer := 0;
  count_delta integer := 0;
BEGIN
  event_key := CASE WHEN TG_OP='DELETE' THEN OLD.event_id ELSE NEW.event_id END;
  SELECT * INTO registration FROM event_registrations WHERE event_id=event_key FOR UPDATE;
  IF NOT FOUND THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Registration not found' USING ERRCODE='23503';
  END IF;
  -- An insert that becomes ON CONFLICT is not a new guest. The AFTER trigger
  -- maintains counters only for rows PostgreSQL actually inserted or updated.
  IF TG_OP='INSERT' AND EXISTS (SELECT 1 FROM event_guests WHERE id=NEW.id OR (event_id=NEW.event_id AND request_id=NEW.request_id)) THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' AND NEW.source='rsvp' AND NOT EXISTS(SELECT 1 FROM event_payments WHERE order_id=NEW.order_id AND state='paid') AND (registration.state<>'open' OR (registration.snapshot->>'endsAt')::timestamptz<=now()) THEN
    RAISE EXCEPTION 'Event registration is closed' USING ERRCODE='42501';
  END IF;
  IF TG_OP<>'INSERT' AND OLD.status='going' THEN before_seats := OLD.party_size; END IF;
  IF TG_OP<>'DELETE' AND NEW.status='going' THEN after_seats := NEW.party_size; END IF;
  IF TG_OP='INSERT' THEN count_delta := 1; END IF;
  IF TG_OP='DELETE' THEN count_delta := -1; END IF;
  IF registration.capacity IS NOT NULL AND registration.registered-before_seats+after_seats > registration.capacity THEN
    IF TG_OP='INSERT' AND NEW.source='rsvp' THEN
      NEW.status := 'waitlist'; after_seats := 0;
    ELSE
      RAISE EXCEPTION 'This event does not have enough available places' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION irsal_event_ticket_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE config jsonb; config_revision integer; ticket jsonb; used integer; waitlisted integer;
BEGIN
  -- The earlier capacity trigger takes the same parent lock. All public/manual
  -- changes, cancellation, check-in and configuration share that serialization.
  SELECT ticketing,ticketing_revision INTO config,config_revision FROM event_registrations WHERE event_id=NEW.event_id FOR UPDATE;
  IF TG_OP='INSERT' AND EXISTS(SELECT 1 FROM event_guests WHERE id=NEW.id OR (event_id=NEW.event_id AND request_id=NEW.request_id)) THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' AND NEW.source='rsvp' AND NOT EXISTS(SELECT 1 FROM event_payments WHERE order_id=NEW.order_id AND state='paid') THEN
    IF NEW.ticketing_revision<>config_revision THEN RAISE EXCEPTION 'Registration settings changed. Refresh and try again.' USING ERRCODE='P0001'; END IF;
    IF (config->>'opensAt')::timestamptz>now() OR (config->>'closesAt')::timestamptz<=now() OR (config->>'endsAt')::timestamptz<=now() THEN
      RAISE EXCEPTION 'Registration is not open' USING ERRCODE='42501';
    END IF;
    IF jsonb_array_length(COALESCE(config->'tickets','[]'::jsonb))>0 AND NEW.ticket_id IS NULL THEN RAISE EXCEPTION 'Choose a ticket type' USING ERRCODE='23514'; END IF;
  END IF;
  IF NEW.ticket_id IS NOT NULL THEN
    SELECT value INTO ticket FROM jsonb_array_elements(COALESCE(config->'tickets','[]'::jsonb)) WHERE value->>'id'=NEW.ticket_id;
    IF ticket IS NULL THEN RAISE EXCEPTION 'Ticket type is unavailable' USING ERRCODE='23514'; END IF;
    IF TG_OP='INSERT' AND NEW.source='rsvp' AND NOT EXISTS(SELECT 1 FROM event_payments WHERE order_id=NEW.order_id AND state='paid') AND (
      NEW.party_size < (ticket->>'minPerOrder')::integer OR NEW.party_size > (ticket->>'maxPerOrder')::integer
      OR (ticket->>'opensAt')::timestamptz>now() OR (ticket->>'closesAt')::timestamptz<=now()
    ) THEN RAISE EXCEPTION 'Ticket is not available for this quantity or time' USING ERRCODE='23514'; END IF;
    IF NEW.status='going' AND ticket->>'capacity' IS NOT NULL THEN
      SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=NEW.event_id AND ticket_id=NEW.ticket_id AND status='going' AND id<>NEW.id;
      IF used+NEW.party_size>(ticket->>'capacity')::integer THEN
        IF TG_OP='INSERT' AND NEW.source='rsvp' AND NOT EXISTS(SELECT 1 FROM event_payments WHERE order_id=NEW.order_id AND state='paid') THEN NEW.status:='waitlist';
        ELSE RAISE EXCEPTION 'Ticket type is at capacity' USING ERRCODE='23514'; END IF;
      END IF;
    END IF;
    IF NEW.checked_in_at IS NOT NULL AND (TG_OP='INSERT' OR OLD.checked_in_at IS NULL) AND (
      (ticket->>'checkInOpensAt')::timestamptz>now() OR (ticket->>'checkInClosesAt')::timestamptz<=now()
    ) THEN RAISE EXCEPTION 'Check-in is outside the ticket entry window' USING ERRCODE='P0001'; END IF;
  END IF;
  IF TG_OP='INSERT' AND NEW.source='rsvp' AND NEW.status='waitlist' THEN
    IF COALESCE((config->>'waitlistEnabled')::boolean,true)=false THEN RAISE EXCEPTION 'This event is sold out; the waitlist is closed' USING ERRCODE='P0001'; END IF;
    IF config->>'waitlistLimit' IS NOT NULL THEN
      SELECT COALESCE(sum(party_size),0) INTO waitlisted FROM event_guests WHERE event_id=NEW.event_id AND status='waitlist';
      IF waitlisted+NEW.party_size>(config->>'waitlistLimit')::integer THEN RAISE EXCEPTION 'The waitlist is full' USING ERRCODE='P0001'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION irsal_create_free_order(event_key text,owner_key text,config_revision integer,order_key text,buyer_name text,buyer_email text,request_key text,request_digest text,manage_digest text,source_tag text,items jsonb) RETURNS text LANGUAGE plpgsql AS $$
DECLARE registration event_registrations%ROWTYPE; previous event_orders%ROWTYPE;
  item jsonb; ticket jsonb; total integer:=0; used integer; line_index integer:=0; order_status text:='going';
BEGIN
  SELECT * INTO registration FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO previous FROM event_orders WHERE event_id=event_key AND request_id=request_key;
  IF FOUND THEN
    IF previous.request_hash<>request_digest THEN RAISE EXCEPTION 'This order attempt changed.' USING ERRCODE='P0001'; END IF;
    RETURN previous.id;
  END IF;
  IF registration.state<>'open' OR (registration.snapshot->>'endsAt')::timestamptz<=now() THEN RAISE EXCEPTION 'Registration is closed.' USING ERRCODE='42501'; END IF;
  IF registration.ticketing_revision<>config_revision THEN RAISE EXCEPTION 'Ticket settings changed. Refresh before reserving.' USING ERRCODE='P0001'; END IF;
  IF jsonb_typeof(items)<>'array' OR jsonb_array_length(items) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'Invalid order items.' USING ERRCODE='23514'; END IF;
  IF (SELECT count(DISTINCT COALESCE(i->>'ticketId','')) FROM jsonb_array_elements(items) i)<>jsonb_array_length(items) THEN RAISE EXCEPTION 'Choose each ticket type once.' USING ERRCODE='23514'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
    IF (item->>'quantity')::integer NOT BETWEEN 1 AND 10 OR jsonb_array_length(item->'admissions')<>(item->>'quantity')::integer THEN RAISE EXCEPTION 'Invalid order quantity.' USING ERRCODE='23514'; END IF;
    total:=total+(item->>'quantity')::integer;
    SELECT value INTO ticket FROM jsonb_array_elements(COALESCE(registration.ticketing->'tickets','[]'::jsonb)) WHERE value->>'id'=item->>'ticketId';
    IF COALESCE((ticket->>'price')::integer,0)>0 THEN RAISE EXCEPTION 'Paid tickets require checkout.' USING ERRCODE='P0001'; END IF;
    IF ticket IS NOT NULL AND ticket->>'capacity' IS NOT NULL THEN
      SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=event_key AND ticket_id=item->>'ticketId' AND status='going';
      used:=used+(SELECT COALESCE(sum(quantity),0) FROM event_payment_holds WHERE event_id=event_key AND ticket_id=item->>'ticketId');
      IF used+(item->>'quantity')::integer>(ticket->>'capacity')::integer THEN order_status:='waitlist'; END IF;
    END IF;
  END LOOP;
  IF total>10 THEN RAISE EXCEPTION 'Reserve up to 10 tickets per order.' USING ERRCODE='23514'; END IF;
  IF registration.capacity IS NOT NULL AND registration.registered+total+(SELECT COALESCE(sum(quantity),0) FROM event_payment_holds WHERE event_id=event_key)>registration.capacity THEN order_status:='waitlist'; END IF;
  INSERT INTO event_orders(id,event_id,owner_id,name,email,request_id,request_hash,manage_hash) VALUES(order_key,event_key,owner_key,buyer_name,buyer_email,request_key,request_digest,manage_digest);
  FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
    INSERT INTO event_guests(id,event_id,owner_id,order_id,order_line,name,email,party_size,status,source,ticket_id,ticket_name,answers,admissions,tracking_source,ticketing_revision)
    VALUES(item->>'id',event_key,owner_key,order_key,line_index,buyer_name,buyer_email,(item->>'quantity')::integer,order_status,'rsvp',item->>'ticketId',item->>'ticketName',item->'answers',item->'admissions',source_tag,config_revision);
    line_index:=line_index+1;
  END LOOP;
  RETURN order_key;
END $$;

CREATE OR REPLACE FUNCTION irsal_manage_free_order(event_key text,manage_digest text,expected_revision integer,config_revision integer,action text,items jsonb) RETURNS text LANGUAGE plpgsql AS $$
DECLARE registration event_registrations%ROWTYPE; current_order event_orders%ROWTYPE; item jsonb; guest event_guests%ROWTYPE;
BEGIN
  SELECT * INTO registration FROM event_registrations WHERE event_id=event_key FOR UPDATE;
  SELECT * INTO current_order FROM event_orders WHERE event_id=event_key AND manage_hash=manage_digest FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable.' USING ERRCODE='42501'; END IF;
  IF action='cancel' AND EXISTS(SELECT 1 FROM event_payments WHERE order_id=current_order.id) THEN RAISE EXCEPTION 'Contact the organizer to request a refund.' USING ERRCODE='P0001'; END IF;
  IF action='cancel' AND NOT EXISTS(SELECT 1 FROM event_guests WHERE order_id=current_order.id AND status<>'cancelled') THEN RETURN current_order.id; END IF;
  IF action='update' AND current_order.revision<>expected_revision AND (SELECT count(*) FROM event_guests WHERE order_id=current_order.id)=jsonb_array_length(items) AND (SELECT count(DISTINCT i->>'id') FROM jsonb_array_elements(items) i)=jsonb_array_length(items) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(items) i LEFT JOIN event_guests g ON g.id=i->>'id' AND g.order_id=current_order.id WHERE g.id IS NULL OR g.admissions IS DISTINCT FROM i->'admissions' OR g.answers IS DISTINCT FROM i->'answers') THEN RETURN current_order.id; END IF;
  IF current_order.revision<>expected_revision OR registration.ticketing_revision<>config_revision THEN RAISE EXCEPTION 'The order or settings changed. Reload your confirmation.' USING ERRCODE='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM event_guests WHERE order_id=current_order.id AND checked_in_count>0) THEN RAISE EXCEPTION 'Contact the host after admission.' USING ERRCODE='P0001'; END IF;
  IF action='cancel' THEN
    UPDATE event_guests SET status='cancelled',revision=revision+1,updated_at=now() WHERE order_id=current_order.id AND status<>'cancelled';
  ELSIF action='update' THEN
    IF COALESCE((registration.ticketing->>'allowEdits')::boolean,true)=false OR EXISTS(SELECT 1 FROM event_guests WHERE order_id=current_order.id AND status='cancelled') THEN RAISE EXCEPTION 'Order details can no longer be edited.' USING ERRCODE='P0001'; END IF;
    IF (SELECT count(*) FROM event_guests WHERE order_id=current_order.id)<>jsonb_array_length(items) OR (SELECT count(DISTINCT i->>'id') FROM jsonb_array_elements(items) i)<>jsonb_array_length(items) THEN RAISE EXCEPTION 'Include every order item once.' USING ERRCODE='23514'; END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
      SELECT * INTO guest FROM event_guests WHERE id=item->>'id' AND order_id=current_order.id FOR UPDATE;
      IF NOT FOUND OR jsonb_array_length(item->'admissions')<>guest.party_size THEN RAISE EXCEPTION 'Order item changed.' USING ERRCODE='P0001'; END IF;
      UPDATE event_guests SET admissions=item->'admissions',answers=item->'answers',revision=revision+1,updated_at=now() WHERE id=guest.id;
    END LOOP;
  ELSE RAISE EXCEPTION 'Unsupported order action.' USING ERRCODE='23514'; END IF;
  RETURN current_order.id;
END $$;

CREATE OR REPLACE FUNCTION irsal_change_free_order_status(event_key text,owner_key text,order_key text,expected_revision integer,next_status text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE current_order event_orders%ROWTYPE;
BEGIN
  PERFORM 1 FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key FOR UPDATE;
  SELECT * INTO current_order FROM event_orders WHERE id=order_key AND event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable.' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM event_payments WHERE order_id=order_key AND (state<>'paid' OR refunded<amount OR next_status<>'cancelled')) THEN RAISE EXCEPTION 'Use the payment refund workflow for this order.' USING ERRCODE='P0001'; END IF;
  IF next_status NOT IN ('going','cancelled') THEN RAISE EXCEPTION 'Unsupported order action.' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM event_guests WHERE order_id=order_key AND status<>next_status) THEN RETURN order_key; END IF;
  IF current_order.revision<>expected_revision THEN RAISE EXCEPTION 'The order changed. Reload before continuing.' USING ERRCODE='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM event_guests WHERE order_id=order_key AND checked_in_count>0) THEN RAISE EXCEPTION 'Undo admission before changing this order.' USING ERRCODE='P0001'; END IF;
  IF next_status='going' AND EXISTS(SELECT 1 FROM event_guests WHERE order_id=order_key AND status<>'waitlist') THEN RAISE EXCEPTION 'Only a complete waitlisted order can be confirmed.' USING ERRCODE='P0001'; END IF;
  UPDATE event_guests SET status=next_status,revision=revision+1,updated_at=now() WHERE order_id=order_key AND status<>next_status;
  RETURN order_key;
END $$;
