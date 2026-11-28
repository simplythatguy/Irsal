-- Transactional attendee communications. No credentials or plaintext management
-- capabilities are stored here. All send payloads use server AES-GCM encryption.
ALTER TABLE event_guests ADD CONSTRAINT event_guests_identity_owner UNIQUE(id,event_id,owner_id);
CREATE TABLE event_email_capabilities (
  source_type text NOT NULL CHECK(source_type IN ('rsvp','order')),
  source_id text NOT NULL,
  event_id text NOT NULL,
  owner_id text NOT NULL,
  guest_id text,
  order_id text,
  manage_hash text NOT NULL,
  sealed_token text NOT NULL CHECK(length(sealed_token) BETWEEN 50 AND 2000),
  key_fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_type,source_id),
  UNIQUE(source_type,source_id,event_id,owner_id),
  CHECK((source_type='rsvp' AND guest_id=source_id AND order_id IS NULL) OR
        (source_type='order' AND order_id=source_id AND guest_id IS NULL)),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_registrations(event_id,owner_id) ON DELETE CASCADE,
  FOREIGN KEY(guest_id,event_id,owner_id) REFERENCES event_guests(id,event_id,owner_id) ON DELETE CASCADE,
  FOREIGN KEY(order_id,event_id,owner_id) REFERENCES event_orders(id,event_id,owner_id) ON DELETE CASCADE
);
CREATE TABLE event_email_outbox (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  event_id text NOT NULL,
  source_type text NOT NULL,
  source_id text NOT NULL,
  source_revision integer NOT NULL CHECK(source_revision>0),
  page_revision integer NOT NULL CHECK(page_revision>0),
  source_email text NOT NULL CHECK(length(source_email) BETWEEN 3 AND 254),
  request_id text NOT NULL,
  request_hash text NOT NULL,
  purpose text NOT NULL CHECK(purpose IN ('confirmation','reminder','event_update','cancellation')),
  state text NOT NULL CHECK(state IN ('review','queued','submitting','unknown','accepted','delivered','bounced','complained','failed','cancelled')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 200),
  preview text NOT NULL CHECK(length(preview)<=16000),
  sealed_payload text NOT NULL CHECK(length(sealed_payload)<=40000),
  payload_hash text NOT NULL,
  key_fingerprint text NOT NULL,
  provider_domain_id text NOT NULL,
  provider_id text UNIQUE,
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
  first_attempt_at timestamptz,
  lease_until timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  send_at timestamptz NOT NULL DEFAULT now(),
  checked_at timestamptz,
  accepted_at timestamptz,
  delivered_at timestamptz,
  attention text NOT NULL DEFAULT '' CHECK(length(attention)<=300),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  UNIQUE(owner_id,event_id,request_id),
  FOREIGN KEY(source_type,source_id,event_id,owner_id) REFERENCES event_email_capabilities(source_type,source_id,event_id,owner_id) ON DELETE CASCADE,
  CHECK(state NOT IN ('accepted','delivered','bounced','complained') OR provider_id IS NOT NULL),
  CHECK(state<>'delivered' OR delivered_at IS NOT NULL)
);
CREATE INDEX event_email_outbox_due ON event_email_outbox(next_attempt_at,id) WHERE state IN ('queued','unknown','submitting');
CREATE INDEX event_email_outbox_owner ON event_email_outbox(owner_id,event_id,created_at DESC,id DESC);
CREATE INDEX event_email_outbox_sync ON event_email_outbox(checked_at,id) WHERE provider_id IS NOT NULL AND state IN ('accepted','delivered');
CREATE TRIGGER event_email_capabilities_owner BEFORE INSERT ON event_email_capabilities FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_email_capabilities_active BEFORE INSERT ON event_email_capabilities FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();
CREATE TRIGGER event_email_outbox_owner BEFORE INSERT ON event_email_outbox FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_email_outbox_active BEFORE INSERT ON event_email_outbox FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();

CREATE FUNCTION irsal_email_capability_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'The original email capability cannot change.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_email_capabilities_immutable BEFORE UPDATE ON event_email_capabilities FOR EACH ROW EXECUTE FUNCTION irsal_email_capability_immutable();

CREATE FUNCTION irsal_email_pending_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM event_email_capabilities WHERE source_type=NEW.source_type AND source_id=NEW.source_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM event_email_outbox e WHERE e.owner_id=NEW.owner_id AND e.event_id=NEW.event_id
    AND e.source_type=NEW.source_type AND e.source_id=NEW.source_id AND e.purpose=NEW.purpose
    AND e.request_id<>NEW.request_id AND e.state IN ('queued','submitting','unknown')) THEN
    RAISE EXCEPTION 'A previous email is pending or unconfirmed. Check it before preparing another.' USING ERRCODE='P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_email_outbox_guard BEFORE INSERT ON event_email_outbox FOR EACH ROW EXECUTE FUNCTION irsal_email_pending_guard();

CREATE FUNCTION irsal_email_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-ARRAY['state','revision','provider_id','attempts','first_attempt_at','lease_until','next_attempt_at','checked_at','accepted_at','delivered_at','attention','expires_at'])
     IS DISTINCT FROM
     (to_jsonb(OLD)-ARRAY['state','revision','provider_id','attempts','first_attempt_at','lease_until','next_attempt_at','checked_at','accepted_at','delivered_at','attention','expires_at']) THEN
    RAISE EXCEPTION 'An email request cannot change after preparation.' USING ERRCODE='23514';
  END IF;
  IF OLD.provider_id IS NOT NULL AND NEW.provider_id IS DISTINCT FROM OLD.provider_id THEN
    RAISE EXCEPTION 'Email provider identity cannot change.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_email_outbox_immutable BEFORE UPDATE ON event_email_outbox FOR EACH ROW EXECUTE FUNCTION irsal_email_immutable();

CREATE FUNCTION irsal_submit_event_email(email_key text,event_key text,owner_key text,expected_revision integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE mail event_email_outbox%ROWTYPE; source_revision integer; source_email text; source_hash text;
BEGIN
  PERFORM 1 FROM event_registrations r JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id
    JOIN studio_users u ON u.id=r.owner_id WHERE r.event_id=event_key AND r.owner_id=owner_key
    AND r.state<>'draft' AND u.enabled=1 AND COALESCE((c.payload->>'archived')::boolean,false)=false FOR SHARE OF r,c,u;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO mail FROM event_email_outbox WHERE id=email_key AND event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Email review unavailable.' USING ERRCODE='42501'; END IF;
  IF mail.state<>'review' THEN RETURN mail.id; END IF;
  IF mail.revision<>expected_revision OR mail.expires_at<=now() THEN RAISE EXCEPTION 'This email review expired. Review it again.' USING ERRCODE='P0001'; END IF;
  IF mail.page_revision IS DISTINCT FROM (SELECT revision FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key) THEN
    RAISE EXCEPTION 'The public event page changed. Review this email again.' USING ERRCODE='P0001';
  END IF;
  IF mail.source_type='rsvp' THEN
    SELECT g.revision,g.email,g.manage_hash INTO source_revision,source_email,source_hash FROM event_guests g
      WHERE g.id=mail.source_id AND g.event_id=event_key AND g.owner_id=owner_key AND g.order_id IS NULL FOR SHARE;
  ELSE
    SELECT o.revision,o.email,o.manage_hash INTO source_revision,source_email,source_hash FROM event_orders o
      WHERE o.id=mail.source_id AND o.event_id=event_key AND o.owner_id=owner_key
      AND EXISTS(SELECT 1 FROM event_guests g WHERE g.order_id=o.id) FOR SHARE;
  END IF;
  IF source_revision IS DISTINCT FROM mail.source_revision OR source_email IS DISTINCT FROM mail.source_email OR
    source_hash IS DISTINCT FROM (SELECT manage_hash FROM event_email_capabilities WHERE source_type=mail.source_type AND source_id=mail.source_id) THEN
    RAISE EXCEPTION 'The recipient or registration changed. Review this email again.' USING ERRCODE='P0001';
  END IF;
  PERFORM 1 FROM event_email_capabilities WHERE source_type=mail.source_type AND source_id=mail.source_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM event_email_outbox e WHERE e.owner_id=mail.owner_id AND e.event_id=mail.event_id
    AND e.source_type=mail.source_type AND e.source_id=mail.source_id AND e.purpose=mail.purpose
    AND e.id<>mail.id AND e.state IN ('queued','submitting','unknown')) THEN
    RAISE EXCEPTION 'A previous email is pending or unconfirmed. Check it before sending another.' USING ERRCODE='P0001';
  END IF;
  IF mail.send_at>now()+interval '366 days' THEN RAISE EXCEPTION 'Choose a send time within one year.' USING ERRCODE='P0001'; END IF;
  IF mail.send_at>mail.created_at AND mail.send_at<=now() THEN RAISE EXCEPTION 'The scheduled send time passed. Review a new time.' USING ERRCODE='P0001'; END IF;
  UPDATE event_email_outbox SET state='queued',revision=revision+1,next_attempt_at=GREATEST(now(),send_at),expires_at=GREATEST(now(),send_at)+interval '1 day' WHERE id=mail.id;
  RETURN mail.id;
END $$;

CREATE FUNCTION irsal_cancel_event_email(email_key text,event_key text,owner_key text,expected_revision integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE mail event_email_outbox%ROWTYPE;
BEGIN
  PERFORM 1 FROM campaigns c JOIN studio_users u ON u.id=c.owner_id WHERE c.id=event_key AND c.owner_id=owner_key
    AND u.enabled=1 AND COALESCE((c.payload->>'archived')::boolean,false)=false FOR SHARE OF c,u;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO mail FROM event_email_outbox WHERE id=email_key AND event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Email unavailable.' USING ERRCODE='42501'; END IF;
  IF mail.state='cancelled' THEN RETURN mail.id; END IF;
  IF mail.revision<>expected_revision OR mail.state NOT IN ('review','queued') OR mail.first_attempt_at IS NOT NULL THEN
    RAISE EXCEPTION 'This email may already be submitting. Refresh its status.' USING ERRCODE='P0001';
  END IF;
  UPDATE event_email_outbox SET state='cancelled',revision=revision+1,next_attempt_at='infinity',attention='Cancelled by the organizer before submission.' WHERE id=mail.id;
  RETURN mail.id;
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON event_email_capabilities TO irsal_runtime;
    GRANT SELECT,INSERT,UPDATE,DELETE ON event_email_outbox TO irsal_runtime;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON event_email_capabilities TO irsal_local_runtime;
    GRANT SELECT,INSERT,UPDATE,DELETE ON event_email_outbox TO irsal_local_runtime;
  END IF;
END $$;
