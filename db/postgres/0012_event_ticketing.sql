-- Ticket choices and registration content are independent of poster revisions.
ALTER TABLE event_registrations ADD COLUMN ticketing jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(ticketing)='object');
ALTER TABLE event_registrations ADD COLUMN ticketing_revision integer NOT NULL DEFAULT 0 CHECK (ticketing_revision>=0);
ALTER TABLE event_guests ADD COLUMN ticket_id text;
ALTER TABLE event_guests ADD COLUMN ticketing_revision integer NOT NULL DEFAULT 0;
ALTER TABLE event_guests ADD COLUMN ticket_name text NOT NULL DEFAULT '' CHECK (length(ticket_name)<=100);
ALTER TABLE event_guests ADD COLUMN answers jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(answers)='array' AND jsonb_array_length(answers)<=20);
ALTER TABLE event_guests ADD COLUMN tracking_source text NOT NULL DEFAULT '' CHECK (length(tracking_source)<=80);
ALTER TABLE event_guests ADD COLUMN checkin_code text NOT NULL DEFAULT gen_random_uuid()::text;
CREATE UNIQUE INDEX event_guests_checkin_code ON event_guests(event_id,checkin_code);
CREATE INDEX event_guests_ticket_counts ON event_guests(event_id,ticket_id,status);

CREATE FUNCTION irsal_event_ticket_rules() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE config jsonb; config_revision integer; ticket jsonb; used integer; waitlisted integer;
BEGIN
  -- The earlier capacity trigger takes the same parent lock. All public/manual
  -- changes, cancellation, check-in and configuration share that serialization.
  SELECT ticketing,ticketing_revision INTO config,config_revision FROM event_registrations WHERE event_id=NEW.event_id FOR UPDATE;
  IF TG_OP='INSERT' AND EXISTS(SELECT 1 FROM event_guests WHERE id=NEW.id OR (event_id=NEW.event_id AND request_id=NEW.request_id)) THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' AND NEW.source='rsvp' THEN
    IF NEW.ticketing_revision<>config_revision THEN RAISE EXCEPTION 'Registration settings changed. Refresh and try again.' USING ERRCODE='P0001'; END IF;
    IF (config->>'opensAt')::timestamptz>now() OR (config->>'closesAt')::timestamptz<=now() OR (config->>'endsAt')::timestamptz<=now() THEN
      RAISE EXCEPTION 'Registration is not open' USING ERRCODE='42501';
    END IF;
    IF jsonb_array_length(COALESCE(config->'tickets','[]'::jsonb))>0 AND NEW.ticket_id IS NULL THEN RAISE EXCEPTION 'Choose a ticket type' USING ERRCODE='23514'; END IF;
  END IF;
  IF NEW.ticket_id IS NOT NULL THEN
    SELECT value INTO ticket FROM jsonb_array_elements(COALESCE(config->'tickets','[]'::jsonb)) WHERE value->>'id'=NEW.ticket_id;
    IF ticket IS NULL THEN RAISE EXCEPTION 'Ticket type is unavailable' USING ERRCODE='23514'; END IF;
    IF TG_OP='INSERT' AND NEW.source='rsvp' AND (
      NEW.party_size < (ticket->>'minPerOrder')::integer OR NEW.party_size > (ticket->>'maxPerOrder')::integer
      OR (ticket->>'opensAt')::timestamptz>now() OR (ticket->>'closesAt')::timestamptz<=now()
    ) THEN RAISE EXCEPTION 'Ticket is not available for this quantity or time' USING ERRCODE='23514'; END IF;
    IF NEW.status='going' AND ticket->>'capacity' IS NOT NULL THEN
      SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=NEW.event_id AND ticket_id=NEW.ticket_id AND status='going' AND id<>NEW.id;
      IF used+NEW.party_size>(ticket->>'capacity')::integer THEN
        IF TG_OP='INSERT' AND NEW.source='rsvp' THEN NEW.status:='waitlist';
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
CREATE TRIGGER event_guests_ticket_rules BEFORE INSERT OR UPDATE ON event_guests FOR EACH ROW EXECUTE FUNCTION irsal_event_ticket_rules();

CREATE FUNCTION irsal_event_ticket_settings() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ticket jsonb; used integer;
BEGIN
  IF NEW.ticketing IS NOT DISTINCT FROM OLD.ticketing THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM event_guests g WHERE g.event_id=NEW.event_id AND g.ticket_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.ticketing->'tickets','[]'::jsonb)) t WHERE t->>'id'=g.ticket_id
  )) THEN RAISE EXCEPTION 'Tickets with registrations cannot be deleted. Close their registration window instead.' USING ERRCODE='P0001'; END IF;
  FOR ticket IN SELECT value FROM jsonb_array_elements(COALESCE(NEW.ticketing->'tickets','[]'::jsonb)) LOOP
    SELECT COALESCE(sum(party_size),0) INTO used FROM event_guests WHERE event_id=NEW.event_id AND ticket_id=ticket->>'id' AND status='going';
    IF ticket->>'capacity' IS NOT NULL AND used>(ticket->>'capacity')::integer THEN RAISE EXCEPTION 'Ticket capacity cannot be below confirmed registrations.' USING ERRCODE='P0001'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER event_registrations_ticket_settings BEFORE UPDATE OF ticketing ON event_registrations FOR EACH ROW EXECUTE FUNCTION irsal_event_ticket_settings();
