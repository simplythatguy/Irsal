-- Operational records are separate from the poster/conversation payload.
-- Existing generation requests, revisions and recovery identities are untouched.
CREATE TABLE event_plans (
  event_id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (event_id, owner_id) REFERENCES campaigns(id, owner_id) ON DELETE CASCADE
);
CREATE INDEX event_plans_owner ON event_plans(owner_id, event_id);

CREATE TABLE event_registrations (
  event_id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','open','closed')),
  capacity integer CHECK (capacity BETWEEN 1 AND 100000),
  registered integer NOT NULL DEFAULT 0 CHECK (registered >= 0),
  guest_count integer NOT NULL DEFAULT 0 CHECK (guest_count BETWEEN 0 AND 100000),
  snapshot jsonb CHECK (snapshot IS NULL OR jsonb_typeof(snapshot)='object'),
  design_revision integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (capacity IS NULL OR registered <= capacity),
  CHECK (state='draft' OR snapshot IS NOT NULL),
  UNIQUE(event_id, owner_id),
  FOREIGN KEY (event_id, owner_id) REFERENCES campaigns(id, owner_id) ON DELETE CASCADE
);
CREATE INDEX event_registrations_owner ON event_registrations(owner_id, event_id);

CREATE TABLE event_guests (
  id text PRIMARY KEY,
  event_id text NOT NULL,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 150),
  email text NOT NULL DEFAULT '' CHECK (length(email) <= 254),
  party_size integer NOT NULL CHECK (party_size BETWEEN 1 AND 10),
  status text NOT NULL CHECK (status IN ('going','waitlist','cancelled')),
  source text NOT NULL CHECK (source IN ('manual','import','rsvp')),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1500),
  checked_in_at timestamptz,
  request_id text,
  request_hash text,
  manage_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (checked_in_at IS NULL OR status='going'),
  UNIQUE(event_id, request_id),
  UNIQUE(event_id, manage_hash),
  FOREIGN KEY (event_id, owner_id) REFERENCES event_registrations(event_id, owner_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX event_guest_email ON event_guests(event_id, lower(email)) WHERE email<>'' AND status<>'cancelled';
CREATE INDEX event_guests_owner_event ON event_guests(owner_id, event_id, created_at, id);

CREATE FUNCTION irsal_require_active_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM campaigns WHERE id=NEW.event_id AND owner_id=NEW.owner_id
    AND COALESCE((payload->>'archived')::boolean,false)=false FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event is unavailable or archived' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_plans_enabled_owner BEFORE INSERT OR UPDATE ON event_plans FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_plans_active_event BEFORE INSERT OR UPDATE ON event_plans FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();
CREATE TRIGGER event_registrations_enabled_owner BEFORE INSERT OR UPDATE ON event_registrations FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_registrations_active_event BEFORE INSERT OR UPDATE ON event_registrations FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();
CREATE TRIGGER event_guests_enabled_owner BEFORE INSERT OR UPDATE ON event_guests FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_guests_active_event BEFORE INSERT OR UPDATE ON event_guests FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();

-- Capacity is enforced in the database, including imports and concurrent public
-- RSVPs. Every guest mutation locks the same registration row. Configuration
-- revisions are independent of attendance counters.
CREATE FUNCTION irsal_event_guest_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF TG_OP='INSERT' AND NEW.source='rsvp' AND (registration.state<>'open' OR (registration.snapshot->>'endsAt')::timestamptz<=now()) THEN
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
CREATE TRIGGER event_guests_capacity BEFORE INSERT OR UPDATE OR DELETE ON event_guests FOR EACH ROW EXECUTE FUNCTION irsal_event_guest_capacity();

CREATE FUNCTION irsal_event_guest_counts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE before_seats integer := 0; after_seats integer := 0; count_delta integer := 0; event_key text;
BEGIN
  event_key := CASE WHEN TG_OP='DELETE' THEN OLD.event_id ELSE NEW.event_id END;
  IF TG_OP<>'INSERT' AND OLD.status='going' THEN before_seats := OLD.party_size; END IF;
  IF TG_OP<>'DELETE' AND NEW.status='going' THEN after_seats := NEW.party_size; END IF;
  IF TG_OP='INSERT' THEN count_delta := 1; END IF;
  IF TG_OP='DELETE' THEN count_delta := -1; END IF;
  UPDATE event_registrations SET registered=registered-before_seats+after_seats, guest_count=guest_count+count_delta WHERE event_id=event_key;
  RETURN NULL;
END $$;
CREATE TRIGGER event_guests_counts AFTER INSERT OR UPDATE OR DELETE ON event_guests FOR EACH ROW EXECUTE FUNCTION irsal_event_guest_counts();

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON event_plans,event_registrations,event_guests TO irsal_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON event_plans,event_registrations,event_guests TO irsal_local_runtime;
  END IF;
END $$;
