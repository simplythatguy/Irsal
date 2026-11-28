-- Applied atomically by npm run db:init. Never edit an applied migration.
-- Reviewed batch email to an event's guests (Message) and invitation
-- capabilities (Invite). One immutable outbox row per recipient carries its
-- own encrypted payload and provider idempotency identity. Invitation tokens
-- are stored only as SHA-256 hashes; the plaintext exists only inside the
-- encrypted email payload.
CREATE TABLE event_message_batches (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  event_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('message','invitation')),
  audience text CHECK(audience IN ('going','checked_in','not_checked_in','waitlist','invited')),
  request_id text NOT NULL,
  request_hash text NOT NULL,
  state text NOT NULL DEFAULT 'review' CHECK(state IN ('review','confirmed','cancelled')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  page_revision integer NOT NULL CHECK(page_revision>0),
  subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 200),
  message text NOT NULL CHECK(length(message)<=3000),
  preview text NOT NULL CHECK(length(preview)<=16000),
  excluded jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(excluded)='array'),
  recipient_count integer NOT NULL CHECK(recipient_count BETWEEN 1 AND 1000),
  key_fingerprint text NOT NULL,
  provider_domain_id text NOT NULL,
  send_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  UNIQUE(owner_id,event_id,request_id),
  UNIQUE(id,event_id,owner_id),
  CHECK((kind='message')=(audience IS NOT NULL)),
  CHECK((state='confirmed')=(confirmed_at IS NOT NULL) OR state='cancelled'),
  CHECK((state='cancelled')=(cancelled_at IS NOT NULL)),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_registrations(event_id,owner_id) ON DELETE CASCADE
);
CREATE INDEX event_message_batches_owner ON event_message_batches(owner_id,event_id,created_at DESC,id DESC);

CREATE TABLE event_invitations (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  event_id text NOT NULL,
  batch_id text NOT NULL,
  email text NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
  name text NOT NULL DEFAULT '' CHECK(length(name)<=150),
  inviter_name text NOT NULL CHECK(length(inviter_name) BETWEEN 1 AND 200),
  note text NOT NULL DEFAULT '' CHECK(length(note)<=1000),
  token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'review' CHECK(status IN ('review','pending','accepted','declined','cancelled')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  guest_id text REFERENCES event_guests(id) ON DELETE SET NULL,
  response_request_id text,
  invited_at timestamptz,
  responded_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id,event_id,owner_id),
  CHECK(status IN ('review','cancelled') OR invited_at IS NOT NULL),
  CHECK(status NOT IN ('accepted','declined') OR (response_request_id IS NOT NULL AND responded_at IS NOT NULL)),
  FOREIGN KEY(batch_id,event_id,owner_id) REFERENCES event_message_batches(id,event_id,owner_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX event_invitations_active_email ON event_invitations(event_id,lower(email)) WHERE status IN ('pending','accepted');
CREATE UNIQUE INDEX event_invitations_batch_email ON event_invitations(batch_id,lower(email));
CREATE INDEX event_invitations_owner ON event_invitations(owner_id,event_id,created_at DESC,id DESC);

CREATE TABLE event_message_recipients (
  id text PRIMARY KEY,
  batch_id text NOT NULL,
  owner_id text NOT NULL,
  event_id text NOT NULL,
  recipient_type text NOT NULL CHECK(recipient_type IN ('guest','invitation')),
  recipient_id text NOT NULL,
  recipient_revision integer NOT NULL CHECK(recipient_revision>0),
  name text NOT NULL DEFAULT '' CHECK(length(name)<=150),
  email text NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
  state text NOT NULL DEFAULT 'review' CHECK(state IN ('review','queued','submitting','unknown','accepted','delivered','bounced','complained','failed','cancelled')),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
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
  UNIQUE(batch_id,recipient_type,recipient_id),
  FOREIGN KEY(batch_id,event_id,owner_id) REFERENCES event_message_batches(id,event_id,owner_id) ON DELETE CASCADE,
  CHECK(state NOT IN ('accepted','delivered','bounced','complained') OR provider_id IS NOT NULL),
  CHECK(state<>'delivered' OR delivered_at IS NOT NULL)
);
CREATE UNIQUE INDEX event_message_recipients_email ON event_message_recipients(batch_id,lower(email));
CREATE INDEX event_message_recipients_due ON event_message_recipients(next_attempt_at,id) WHERE state IN ('queued','unknown','submitting');
CREATE INDEX event_message_recipients_sync ON event_message_recipients(checked_at,id) WHERE provider_id IS NOT NULL AND state IN ('accepted','delivered');

CREATE TRIGGER event_message_batches_owner BEFORE INSERT ON event_message_batches FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_message_batches_active BEFORE INSERT ON event_message_batches FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();
CREATE TRIGGER event_invitations_owner BEFORE INSERT ON event_invitations FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_invitations_active BEFORE INSERT ON event_invitations FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();
CREATE TRIGGER event_message_recipients_owner BEFORE INSERT ON event_message_recipients FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_message_recipients_active BEFORE INSERT ON event_message_recipients FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();

-- A batch's recipient set is fixed when it is prepared.
CREATE FUNCTION irsal_message_recipient_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM event_message_batches WHERE id=NEW.batch_id AND state='review' AND created_at=now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recipients can be added only while preparing a review.' USING ERRCODE='23514';
  END IF;
  IF NEW.state<>'review' THEN
    RAISE EXCEPTION 'Recipients start under review.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_message_recipients_insert BEFORE INSERT ON event_message_recipients FOR EACH ROW EXECUTE FUNCTION irsal_message_recipient_insert();

CREATE FUNCTION irsal_message_batch_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-ARRAY['state','revision','confirmed_at','cancelled_at'])
     IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','revision','confirmed_at','cancelled_at']) THEN
    RAISE EXCEPTION 'A message review cannot change after preparation.' USING ERRCODE='23514';
  END IF;
  IF OLD.state<>NEW.state AND NOT (OLD.state='review' AND NEW.state IN ('confirmed','cancelled'))
     AND NOT (OLD.state='confirmed' AND NEW.state='cancelled') THEN
    RAISE EXCEPTION 'This message cannot return to an earlier state.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_message_batches_immutable BEFORE UPDATE ON event_message_batches FOR EACH ROW EXECUTE FUNCTION irsal_message_batch_immutable();

CREATE FUNCTION irsal_message_recipient_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-ARRAY['state','revision','provider_id','attempts','first_attempt_at','lease_until','next_attempt_at','checked_at','accepted_at','delivered_at','attention','expires_at'])
     IS DISTINCT FROM
     (to_jsonb(OLD)-ARRAY['state','revision','provider_id','attempts','first_attempt_at','lease_until','next_attempt_at','checked_at','accepted_at','delivered_at','attention','expires_at']) THEN
    RAISE EXCEPTION 'A message recipient cannot change after preparation.' USING ERRCODE='23514';
  END IF;
  IF OLD.provider_id IS NOT NULL AND NEW.provider_id IS DISTINCT FROM OLD.provider_id THEN
    RAISE EXCEPTION 'Email provider identity cannot change.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_message_recipients_immutable BEFORE UPDATE ON event_message_recipients FOR EACH ROW EXECUTE FUNCTION irsal_message_recipient_immutable();

CREATE FUNCTION irsal_invitation_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-ARRAY['status','revision','guest_id','response_request_id','invited_at','responded_at'])
     IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','revision','guest_id','response_request_id','invited_at','responded_at']) THEN
    RAISE EXCEPTION 'An invitation cannot change after preparation.' USING ERRCODE='23514';
  END IF;
  IF OLD.status<>NEW.status AND NOT (OLD.status='review' AND NEW.status IN ('pending','cancelled'))
     AND NOT (OLD.status='pending' AND NEW.status IN ('accepted','declined','cancelled')) THEN
    RAISE EXCEPTION 'This invitation cannot return to an earlier state.' USING ERRCODE='23514';
  END IF;
  IF OLD.response_request_id IS NOT NULL AND NEW.response_request_id IS DISTINCT FROM OLD.response_request_id THEN
    RAISE EXCEPTION 'An invitation response cannot change.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER event_invitations_immutable BEFORE UPDATE ON event_invitations FOR EACH ROW EXECUTE FUNCTION irsal_invitation_immutable();

-- The one definition of each Message group. Review and confirmation both read
-- it, so a confirmed batch is exactly the recipient set the host reviewed.
CREATE FUNCTION irsal_event_message_audience(event_key text,owner_key text,audience_key text)
RETURNS TABLE(recipient_type text,recipient_id text,recipient_revision integer,email text,name text,reason text)
LANGUAGE sql STABLE AS $$
  WITH people AS (
    SELECT 'guest'::text AS kind,g.id,g.revision,g.email,g.name,g.created_at FROM event_guests g
    WHERE g.event_id=event_key AND g.owner_id=owner_key AND (
      (audience_key='going' AND g.status='going') OR
      (audience_key='checked_in' AND g.status='going' AND (g.checked_in_count>0 OR g.checked_in_at IS NOT NULL)) OR
      (audience_key='not_checked_in' AND g.status='going' AND g.checked_in_count=0 AND g.checked_in_at IS NULL) OR
      (audience_key='waitlist' AND g.status='waitlist'))
    UNION ALL
    SELECT 'invitation',i.id,i.revision,i.email,i.name,i.created_at FROM event_invitations i
    WHERE audience_key='invited' AND i.event_id=event_key AND i.owner_id=owner_key AND i.status='pending' AND i.expires_at>now()
  ), ranked AS (
    SELECT p.*,row_number() OVER (PARTITION BY lower(p.email) ORDER BY p.created_at,p.id) AS n FROM people p
  )
  SELECT kind,id,revision,email,name,CASE WHEN email='' THEN 'no_email' WHEN n>1 THEN 'duplicate_email' END
  FROM ranked ORDER BY created_at,id
$$;

CREATE FUNCTION irsal_confirm_event_message(batch_key text,event_key text,owner_key text,expected_revision integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE batch event_message_batches%ROWTYPE; page_revision integer;
BEGIN
  -- Guest writes lock this registration row, so the comparison below sees a stable guest list.
  SELECT r.revision INTO page_revision FROM event_registrations r JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id
    JOIN studio_users u ON u.id=r.owner_id WHERE r.event_id=event_key AND r.owner_id=owner_key
    AND r.state<>'draft' AND u.enabled=1 AND COALESCE((c.payload->>'archived')::boolean,false)=false FOR UPDATE OF r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO batch FROM event_message_batches WHERE id=batch_key AND event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message review unavailable.' USING ERRCODE='42501'; END IF;
  IF batch.state='confirmed' THEN RETURN batch.id; END IF;
  IF batch.state<>'review' OR batch.revision<>expected_revision OR batch.expires_at<=now() THEN
    RAISE EXCEPTION 'This review expired. Review it again.' USING ERRCODE='P0001';
  END IF;
  IF batch.page_revision<>page_revision THEN
    RAISE EXCEPTION 'The public event page changed. Review it again.' USING ERRCODE='P0001';
  END IF;
  IF batch.send_at>batch.created_at AND batch.send_at<=now() THEN
    RAISE EXCEPTION 'The scheduled send time passed. Review a new time.' USING ERRCODE='P0001';
  END IF;
  IF (SELECT count(*) FROM event_message_recipients WHERE batch_id=batch.id AND state='review')<>batch.recipient_count
     OR EXISTS(SELECT 1 FROM event_message_recipients WHERE batch_id=batch.id AND state<>'review') THEN
    RAISE EXCEPTION 'The guest list changed. Review it again.' USING ERRCODE='P0001';
  END IF;
  IF batch.kind='message' THEN
    IF EXISTS((SELECT a.recipient_type,a.recipient_id,a.recipient_revision,a.email FROM irsal_event_message_audience(event_key,owner_key,batch.audience) a WHERE a.reason IS NULL)
              EXCEPT (SELECT m.recipient_type,m.recipient_id,m.recipient_revision,m.email FROM event_message_recipients m WHERE m.batch_id=batch.id))
       OR EXISTS((SELECT m.recipient_type,m.recipient_id,m.recipient_revision,m.email FROM event_message_recipients m WHERE m.batch_id=batch.id)
              EXCEPT (SELECT a.recipient_type,a.recipient_id,a.recipient_revision,a.email FROM irsal_event_message_audience(event_key,owner_key,batch.audience) a WHERE a.reason IS NULL)) THEN
      RAISE EXCEPTION 'The guest list changed. Review it again.' USING ERRCODE='P0001';
    END IF;
  ELSE
    IF EXISTS(SELECT 1 FROM event_message_recipients m LEFT JOIN event_invitations i ON i.id=m.recipient_id AND i.batch_id=m.batch_id
              WHERE m.batch_id=batch.id AND (m.recipient_type<>'invitation' OR i.id IS NULL OR i.status<>'review' OR i.email<>m.email
                OR EXISTS(SELECT 1 FROM event_guests g WHERE g.event_id=event_key AND lower(g.email)=lower(m.email) AND g.status<>'cancelled'))) THEN
      RAISE EXCEPTION 'The guest list changed. Review it again.' USING ERRCODE='P0001';
    END IF;
    BEGIN
      UPDATE event_invitations SET status='pending',invited_at=now() WHERE batch_id=batch.id AND status='review';
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'The guest list changed. Review it again.' USING ERRCODE='P0001';
    END;
  END IF;
  UPDATE event_message_recipients SET state='queued',revision=revision+1,next_attempt_at=GREATEST(now(),send_at),
    expires_at=GREATEST(now(),send_at)+interval '1 day' WHERE batch_id=batch.id AND state='review';
  UPDATE event_message_batches SET state='confirmed',revision=revision+1,confirmed_at=now() WHERE id=batch.id;
  RETURN batch.id;
END $$;

-- Cancellation stops only mail that was never attempted. Ambiguous or accepted
-- mail keeps its receipt; the dispatcher will not retry a cancelled batch.
CREATE FUNCTION irsal_cancel_event_message(batch_key text,event_key text,owner_key text,expected_revision integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE batch event_message_batches%ROWTYPE;
BEGIN
  PERFORM 1 FROM campaigns c JOIN studio_users u ON u.id=c.owner_id WHERE c.id=event_key AND c.owner_id=owner_key
    AND u.enabled=1 AND COALESCE((c.payload->>'archived')::boolean,false)=false FOR SHARE OF c,u;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  SELECT * INTO batch FROM event_message_batches WHERE id=batch_key AND event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message unavailable.' USING ERRCODE='42501'; END IF;
  IF batch.state='cancelled' THEN RETURN batch.id; END IF;
  IF batch.revision<>expected_revision THEN
    RAISE EXCEPTION 'This message changed. Refresh its status.' USING ERRCODE='P0001';
  END IF;
  UPDATE event_message_recipients SET state='cancelled',revision=revision+1,lease_until=NULL,next_attempt_at='infinity',
    attention='Cancelled by the organizer before submission.'
    WHERE batch_id=batch.id AND state IN ('review','queued') AND first_attempt_at IS NULL;
  UPDATE event_invitations i SET status='cancelled',revision=revision+1 WHERE i.batch_id=batch.id AND i.status IN ('review','pending')
    AND EXISTS(SELECT 1 FROM event_message_recipients m WHERE m.batch_id=batch.id AND m.recipient_id=i.id AND m.state='cancelled');
  UPDATE event_message_batches SET state='cancelled',revision=revision+1,cancelled_at=now() WHERE id=batch.id;
  RETURN batch.id;
END $$;

-- Runs inside the public registration transaction, after the guest insert.
-- Any refusal rolls that registration back.
CREATE FUNCTION irsal_accept_event_invitation(invitation_key text,event_key text,request_key text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE invitation event_invitations%ROWTYPE; guest_key text; guest_email text;
BEGIN
  SELECT * INTO invitation FROM event_invitations WHERE id=invitation_key AND event_id=event_key FOR UPDATE;
  SELECT id,email INTO guest_key,guest_email FROM event_guests WHERE event_id=event_key AND request_id=request_key;
  IF invitation.id IS NULL OR guest_key IS NULL OR lower(guest_email)<>lower(invitation.email) THEN
    RAISE EXCEPTION 'This invitation is unavailable.' USING ERRCODE='P0001';
  END IF;
  IF invitation.status='accepted' AND invitation.response_request_id=request_key THEN RETURN invitation.id; END IF;
  IF invitation.status<>'pending' OR invitation.expires_at<=now() THEN
    RAISE EXCEPTION 'This invitation is unavailable.' USING ERRCODE='P0001';
  END IF;
  UPDATE event_invitations SET status='accepted',revision=revision+1,guest_id=guest_key,response_request_id=request_key,responded_at=now()
    WHERE id=invitation.id;
  RETURN invitation.id;
END $$;

DO $$ DECLARE role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['irsal_runtime','irsal_local_runtime'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('GRANT SELECT,INSERT,UPDATE ON event_message_batches,event_message_recipients,event_invitations TO %I',role_name);
  END IF;
 END LOOP;
END $$;
