-- Free orders group ticket lines; existing guests remain the inventory ledger.
-- Admissions live on that same locked row so individual and group check-in
-- cannot diverge. Legacy capability links and group codes remain valid.
CREATE TABLE event_orders (
  id text PRIMARY KEY,
  event_id text NOT NULL,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 150),
  email text NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
  request_id text NOT NULL,
  request_hash text NOT NULL,
  manage_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id,request_id),
  UNIQUE(event_id,manage_hash),
  UNIQUE(id,event_id,owner_id),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_registrations(event_id,owner_id) ON DELETE CASCADE
);
CREATE INDEX event_orders_owner_event ON event_orders(owner_id,event_id,created_at,id);
CREATE TRIGGER event_orders_enabled_owner BEFORE INSERT OR UPDATE ON event_orders FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_orders_active_event BEFORE INSERT OR UPDATE ON event_orders FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();
ALTER TABLE event_guests ADD COLUMN order_id text;
ALTER TABLE event_guests ADD COLUMN order_line integer NOT NULL DEFAULT 0 CHECK(order_line BETWEEN 0 AND 9);
ALTER TABLE event_guests ADD CONSTRAINT event_guests_order FOREIGN KEY(order_id,event_id,owner_id) REFERENCES event_orders(id,event_id,owner_id) ON DELETE CASCADE;
CREATE INDEX event_guests_order ON event_guests(order_id);
ALTER TABLE event_guests ADD COLUMN admissions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(admissions)='array' AND jsonb_array_length(admissions)<=10);
ALTER TABLE event_guests ADD COLUMN checked_in_count integer NOT NULL DEFAULT 0 CHECK(checked_in_count BETWEEN 0 AND party_size);

-- One buyer may have several lines in the same order. The parent-row lock
-- preserves the existing protection against a second active registration.
DROP INDEX event_guest_email;
CREATE INDEX event_guest_email_lookup ON event_guests(event_id,lower(email)) WHERE email<>'' AND status<>'cancelled';
CREATE FUNCTION irsal_event_admissions() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE result jsonb:='[]'::jsonb; person jsonb; old_person jsonb; position integer;
  count_in integer:=0; latest_in timestamptz; config jsonb; ticket jsonb;
BEGIN
  SELECT ticketing INTO config FROM event_registrations WHERE event_id=NEW.event_id FOR UPDATE;
  IF NEW.email<>'' AND NEW.status<>'cancelled' AND EXISTS(
    SELECT 1 FROM event_guests g WHERE g.event_id=NEW.event_id AND lower(g.email)=lower(NEW.email)
    AND g.id<>NEW.id AND g.status<>'cancelled' AND (NEW.order_id IS NULL OR g.order_id IS DISTINCT FROM NEW.order_id)
  ) THEN RAISE EXCEPTION 'An active registration already uses this email.' USING ERRCODE='23505'; END IF;
  IF TG_OP='UPDATE' AND OLD.order_id IS NOT NULL AND (NEW.order_id IS DISTINCT FROM OLD.order_id OR NEW.party_size<>OLD.party_size OR NEW.ticket_id IS DISTINCT FROM OLD.ticket_id OR NEW.name IS DISTINCT FROM OLD.name OR NEW.email IS DISTINCT FROM OLD.email) THEN
    RAISE EXCEPTION 'Change order tickets through the order workflow.' USING ERRCODE='P0001';
  END IF;
  IF TG_OP='UPDATE' AND NEW.party_size<OLD.party_size AND EXISTS(
    SELECT 1 FROM jsonb_array_elements(OLD.admissions) WITH ORDINALITY a(value,n) WHERE n>NEW.party_size AND value->>'checkedInAt' IS NOT NULL
  ) THEN RAISE EXCEPTION 'Undo admission before removing an attended ticket.' USING ERRCODE='P0001'; END IF;
  FOR position IN 0..NEW.party_size-1 LOOP
    person:=NEW.admissions->position;
    IF person IS NULL THEN person:=jsonb_build_object('id',gen_random_uuid()::text,'name',CASE WHEN position=0 THEN NEW.name ELSE 'Guest '||(position+1)::text END,'email',CASE WHEN position=0 THEN NEW.email ELSE '' END,'answers','[]'::jsonb,'checkedInAt',NEW.checked_in_at); END IF;
    IF TG_OP='UPDATE' THEN
      old_person:=OLD.admissions->position;
      IF NEW.admissions IS NOT DISTINCT FROM OLD.admissions THEN
        IF position=0 AND NEW.name IS DISTINCT FROM OLD.name THEN person:=jsonb_set(person,'{name}',to_jsonb(NEW.name)); END IF;
        IF position=0 AND NEW.email IS DISTINCT FROM OLD.email THEN person:=jsonb_set(person,'{email}',to_jsonb(NEW.email)); END IF;
        IF NEW.checked_in_at IS DISTINCT FROM OLD.checked_in_at THEN
          person:=jsonb_set(person,'{checkedInAt}',COALESCE(to_jsonb(NEW.checked_in_at),'null'::jsonb));
        END IF;
      ELSIF old_person IS NOT NULL AND person->>'id' IS DISTINCT FROM old_person->>'id' THEN
        RAISE EXCEPTION 'Admission identity cannot change.' USING ERRCODE='P0001';
      END IF;
    END IF;
    IF NEW.status<>'going' THEN person:=jsonb_set(person,'{checkedInAt}','null'::jsonb); END IF;
    IF person->>'id' IS NULL OR person->>'id' !~ '^[a-f0-9-]{36}$' OR length(btrim(COALESCE(person->>'name','')) ) NOT BETWEEN 1 AND 150
      OR length(COALESCE(person->>'email',''))>254 OR jsonb_typeof(person->'answers') IS DISTINCT FROM 'array' OR jsonb_array_length(person->'answers')>20 THEN
      RAISE EXCEPTION 'Invalid attendee details.' USING ERRCODE='23514';
    END IF;
    IF person->>'checkedInAt' IS NOT NULL THEN count_in:=count_in+1; latest_in:=GREATEST(latest_in,(person->>'checkedInAt')::timestamptz); END IF;
    result:=result||jsonb_build_array(person);
  END LOOP;
  IF jsonb_array_length(NEW.admissions)>NEW.party_size AND (TG_OP='INSERT' OR NEW.admissions IS DISTINCT FROM OLD.admissions) THEN RAISE EXCEPTION 'One attendee is required per ticket.' USING ERRCODE='23514'; END IF;
  IF (SELECT count(DISTINCT a->>'id') FROM jsonb_array_elements(result) a)<>NEW.party_size THEN RAISE EXCEPTION 'Duplicate admission identity.' USING ERRCODE='23514'; END IF;
  IF count_in>(CASE WHEN TG_OP='INSERT' THEN 0 ELSE OLD.checked_in_count END) AND NEW.ticket_id IS NOT NULL THEN
    SELECT value INTO ticket FROM jsonb_array_elements(COALESCE(config->'tickets','[]'::jsonb)) WHERE value->>'id'=NEW.ticket_id;
    IF (ticket->>'checkInOpensAt')::timestamptz>now() OR (ticket->>'checkInClosesAt')::timestamptz<=now() THEN
      RAISE EXCEPTION 'Check-in is outside the ticket entry window.' USING ERRCODE='P0001';
    END IF;
  END IF;
  NEW.admissions:=result;
  NEW.checked_in_count:=count_in;
  NEW.checked_in_at:=CASE WHEN count_in=NEW.party_size THEN latest_in ELSE NULL END;
  RETURN NEW;
END $$;
CREATE TRIGGER event_guests_admissions BEFORE INSERT OR UPDATE ON event_guests FOR EACH ROW EXECUTE FUNCTION irsal_event_admissions();
-- Backfill also covers disabled owners and archived events. Suspend only the
-- known write/counter triggers while the migration holds the table lock.
ALTER TABLE event_guests DISABLE TRIGGER event_guests_enabled_owner;
ALTER TABLE event_guests DISABLE TRIGGER event_guests_active_event;
ALTER TABLE event_guests DISABLE TRIGGER event_guests_capacity;
ALTER TABLE event_guests DISABLE TRIGGER event_guests_counts;
ALTER TABLE event_guests DISABLE TRIGGER event_guests_ticket_rules;
ALTER TABLE event_guests DISABLE TRIGGER event_guests_admissions;
UPDATE event_guests g SET admissions=(SELECT jsonb_agg(jsonb_build_object('id',gen_random_uuid()::text,'name',CASE WHEN n=1 THEN g.name ELSE 'Guest '||n::text END,'email',CASE WHEN n=1 THEN g.email ELSE '' END,'answers','[]'::jsonb,'checkedInAt',g.checked_in_at) ORDER BY n) FROM generate_series(1,g.party_size) n),checked_in_count=CASE WHEN checked_in_at IS NOT NULL THEN party_size ELSE 0 END;
ALTER TABLE event_guests ENABLE TRIGGER event_guests_enabled_owner;
ALTER TABLE event_guests ENABLE TRIGGER event_guests_active_event;
ALTER TABLE event_guests ENABLE TRIGGER event_guests_capacity;
ALTER TABLE event_guests ENABLE TRIGGER event_guests_counts;
ALTER TABLE event_guests ENABLE TRIGGER event_guests_ticket_rules;
ALTER TABLE event_guests ENABLE TRIGGER event_guests_admissions;

CREATE FUNCTION irsal_event_order_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE order_key text;
BEGIN
  order_key:=CASE WHEN TG_OP='DELETE' THEN OLD.order_id ELSE NEW.order_id END;
  IF order_key IS NOT NULL THEN
    UPDATE event_orders SET revision=revision+1,updated_at=now() WHERE id=order_key;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER event_guests_order_revision AFTER INSERT OR UPDATE OR DELETE ON event_guests FOR EACH ROW EXECUTE FUNCTION irsal_event_order_revision();

CREATE FUNCTION irsal_create_free_order(event_key text,owner_key text,config_revision integer,order_key text,buyer_name text,buyer_email text,request_key text,request_digest text,manage_digest text,source_tag text,items jsonb) RETURNS text LANGUAGE plpgsql AS $$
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
    IF ticket IS NOT NULL AND ticket->>'capacity' IS NOT NULL THEN
      SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=event_key AND ticket_id=item->>'ticketId' AND status='going';
      IF used+(item->>'quantity')::integer>(ticket->>'capacity')::integer THEN order_status:='waitlist'; END IF;
    END IF;
  END LOOP;
  IF total>10 THEN RAISE EXCEPTION 'Reserve up to 10 tickets per order.' USING ERRCODE='23514'; END IF;
  IF registration.capacity IS NOT NULL AND registration.registered+total>registration.capacity THEN order_status:='waitlist'; END IF;
  INSERT INTO event_orders(id,event_id,owner_id,name,email,request_id,request_hash,manage_hash) VALUES(order_key,event_key,owner_key,buyer_name,buyer_email,request_key,request_digest,manage_digest);
  FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
    INSERT INTO event_guests(id,event_id,owner_id,order_id,order_line,name,email,party_size,status,source,ticket_id,ticket_name,answers,admissions,tracking_source,ticketing_revision)
    VALUES(item->>'id',event_key,owner_key,order_key,line_index,buyer_name,buyer_email,(item->>'quantity')::integer,order_status,'rsvp',item->>'ticketId',item->>'ticketName',item->'answers',item->'admissions',source_tag,config_revision);
    line_index:=line_index+1;
  END LOOP;
  RETURN order_key;
END $$;

CREATE FUNCTION irsal_manage_free_order(event_key text,manage_digest text,expected_revision integer,config_revision integer,action text,items jsonb) RETURNS text LANGUAGE plpgsql AS $$
DECLARE registration event_registrations%ROWTYPE; current_order event_orders%ROWTYPE; item jsonb; guest event_guests%ROWTYPE;
BEGIN
  SELECT * INTO registration FROM event_registrations WHERE event_id=event_key FOR UPDATE;
  SELECT * INTO current_order FROM event_orders WHERE event_id=event_key AND manage_hash=manage_digest FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable.' USING ERRCODE='42501'; END IF;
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
CREATE FUNCTION irsal_change_free_order_status(event_key text,owner_key text,order_key text,expected_revision integer,next_status text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE current_order event_orders%ROWTYPE;
BEGIN
  PERFORM 1 FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key FOR UPDATE;
  SELECT * INTO current_order FROM event_orders WHERE id=order_key AND event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable.' USING ERRCODE='42501'; END IF;
  IF next_status NOT IN ('going','cancelled') THEN RAISE EXCEPTION 'Unsupported order action.' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM event_guests WHERE order_id=order_key AND status<>next_status) THEN RETURN order_key; END IF;
  IF current_order.revision<>expected_revision THEN RAISE EXCEPTION 'The order changed. Reload before continuing.' USING ERRCODE='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM event_guests WHERE order_id=order_key AND checked_in_count>0) THEN RAISE EXCEPTION 'Undo admission before changing this order.' USING ERRCODE='P0001'; END IF;
  IF next_status='going' AND EXISTS(SELECT 1 FROM event_guests WHERE order_id=order_key AND status<>'waitlist') THEN RAISE EXCEPTION 'Only a complete waitlisted order can be confirmed.' USING ERRCODE='P0001'; END IF;
  UPDATE event_guests SET status=next_status,revision=revision+1,updated_at=now() WHERE order_id=order_key AND status<>next_status;
  RETURN order_key;
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON event_orders TO irsal_runtime; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON event_orders TO irsal_local_runtime; END IF;
END $$;
