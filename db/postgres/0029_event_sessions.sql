CREATE TABLE event_sessions (
 event_id text PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
 owner_id text NOT NULL REFERENCES studio_users(id),
 revision integer NOT NULL DEFAULT 1,
 published_revision integer NOT NULL DEFAULT 0,
 draft jsonb NOT NULL,
 published jsonb,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE event_session_bookings (
 event_id text NOT NULL REFERENCES event_sessions(event_id) ON DELETE CASCADE,
 guest_id text NOT NULL REFERENCES event_guests(id) ON DELETE CASCADE,
 admission_id text NOT NULL,
 session_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(event_id,guest_id,admission_id,session_id)
);
CREATE TABLE event_session_requests (
 event_id text NOT NULL REFERENCES event_sessions(event_id) ON DELETE CASCADE,
 subject_key text NOT NULL,
 request_id text NOT NULL,
 request_hash text NOT NULL,
 result jsonb NOT NULL,
 PRIMARY KEY(event_id,subject_key,request_id)
);
CREATE INDEX event_session_capacity ON event_session_bookings(event_id,session_id);

CREATE FUNCTION irsal_session_booking_active(event_key text,guest_key text,admission_key text)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM event_guests g WHERE g.id=guest_key AND g.event_id=event_key AND g.status='going'
 AND ((jsonb_array_length(g.admissions)=0 AND g.party_size=1 AND admission_key=g.id)
   OR EXISTS(SELECT 1 FROM jsonb_array_elements(g.admissions) a WHERE a->>'id'=admission_key))
 AND NOT EXISTS(SELECT 1 FROM event_payments p WHERE p.order_id=g.order_id AND (p.state<>'paid' OR NOT p.fulfilled)))
$$;

CREATE FUNCTION irsal_session_tickets(event_key text,capability_kind text,capability_hash text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE owner_key text; subject text; g event_guests%ROWTYPE; a jsonb; tickets jsonb:='[]'::jsonb; legacy boolean:=false;
BEGIN
 SELECT owner_id INTO owner_key FROM campaigns WHERE id=event_key;
 PERFORM 1 FROM studio_users WHERE id=owner_key AND enabled=1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM campaign_groups cg JOIN campaigns c ON c.group_id=cg.id AND c.owner_id=cg.owner_id WHERE c.id=event_key AND c.owner_id=owner_key AND cg.archived=0 FOR SHARE OF cg;
 IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM campaigns WHERE id=event_key AND owner_id=owner_key AND NOT COALESCE((payload->>'archived')::boolean,false) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key AND state<>'draft' AND snapshot IS NOT NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
 IF capability_kind='order' THEN
  SELECT id INTO subject FROM event_orders WHERE event_id=event_key AND owner_id=owner_key AND manage_hash=capability_hash FOR SHARE;
  IF subject IS NULL THEN RAISE EXCEPTION 'A confirmed private registration is required.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM event_payments WHERE order_id=subject FOR SHARE;
  IF EXISTS(SELECT 1 FROM event_payments WHERE order_id=subject AND (state<>'paid' OR NOT fulfilled)) THEN RAISE EXCEPTION 'A confirmed private registration is required.' USING ERRCODE='42501'; END IF;
 ELSIF capability_kind='rsvp' THEN
  SELECT id INTO subject FROM event_guests WHERE event_id=event_key AND owner_id=owner_key AND manage_hash=capability_hash AND order_id IS NULL AND status='going' FOR SHARE;
 ELSE RAISE EXCEPTION 'A private management link is required.' USING ERRCODE='42501'; END IF;
 IF subject IS NULL THEN RAISE EXCEPTION 'A confirmed private registration is required.' USING ERRCODE='42501'; END IF;
 FOR g IN SELECT * FROM event_guests WHERE event_id=event_key AND owner_id=owner_key AND status='going' AND ((capability_kind='order' AND order_id=subject) OR (capability_kind='rsvp' AND id=subject)) FOR SHARE LOOP
  IF jsonb_array_length(g.admissions)>0 THEN
   FOR a IN SELECT value FROM jsonb_array_elements(g.admissions) LOOP
    tickets:=tickets||jsonb_build_array(jsonb_build_object('guestId',g.id,'admissionId',a->>'id','name',a->>'name','ticketName',COALESCE(NULLIF(g.ticket_name,''),'General admission')));
   END LOOP;
  ELSIF g.party_size=1 THEN
   tickets:=tickets||jsonb_build_array(jsonb_build_object('guestId',g.id,'admissionId',g.id,'name',g.name,'ticketName',COALESCE(NULLIF(g.ticket_name,''),'General admission')));
  ELSE legacy:=true;
  END IF;
 END LOOP;
 IF tickets='[]'::jsonb AND NOT legacy THEN RAISE EXCEPTION 'A confirmed private registration is required.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('subject',capability_kind||':'||subject,'tickets',tickets,'legacyGroup',legacy);
END $$;

CREATE FUNCTION irsal_write_sessions(event_key text,owner_key text,request_key text,request_digest text,input_value jsonb)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE config event_sessions%ROWTYPE; prior text; session jsonb; old_session jsonb; n integer; expected integer:=(input_value->>'revision')::integer;
BEGIN
 PERFORM 1 FROM studio_users WHERE id=owner_key AND enabled=1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable.' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM campaign_groups g JOIN campaigns c ON c.group_id=g.id AND c.owner_id=g.owner_id WHERE c.id=event_key AND c.owner_id=owner_key AND g.archived=0 FOR SHARE OF g;
 IF NOT FOUND THEN RAISE EXCEPTION 'An active owned organization is required.' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM campaigns WHERE id=event_key AND owner_id=owner_key AND NOT COALESCE((payload->>'archived')::boolean,false) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable or archived.' USING ERRCODE='42501'; END IF;
 SELECT * INTO config FROM event_sessions WHERE event_id=event_key AND owner_id=owner_key FOR UPDATE;
 SELECT request_hash INTO prior FROM event_session_requests WHERE event_id=event_key AND subject_key='host:'||owner_key AND request_id=request_key;
 IF FOUND THEN
  IF prior<>request_digest THEN RAISE EXCEPTION 'This operation changed. Retry the original request.' USING ERRCODE='P0001'; END IF;
  RETURN;
 END IF;
 IF config.event_id IS NULL THEN
  IF expected<>0 OR input_value->>'action'<>'save' THEN RAISE EXCEPTION 'Save and review this schedule before publishing.' USING ERRCODE='P0001'; END IF;
  INSERT INTO event_sessions(event_id,owner_id,draft) VALUES(event_key,owner_key,input_value->'draft');
 ELSE
  IF config.revision<>expected THEN RAISE EXCEPTION 'The schedule changed. Reload before saving or publishing.' USING ERRCODE='P0001'; END IF;
  IF input_value->>'action'='publish' THEN
   IF config.draft<>input_value->'draft' THEN RAISE EXCEPTION 'Save and review these exact sessions before publishing.' USING ERRCODE='P0001'; END IF;
   PERFORM 1 FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key AND state<>'draft' AND snapshot IS NOT NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Publish the reviewed event page first.' USING ERRCODE='P0001'; END IF;
   IF (config.draft->>'enabled')::boolean AND (config.draft->>'expiresAt')::timestamptz<=now() THEN RAISE EXCEPTION 'Choose a future agenda expiry.' USING ERRCODE='P0001'; END IF;
   FOR old_session IN SELECT value FROM jsonb_array_elements(COALESCE(config.published->'sessions','[]'::jsonb)) LOOP
    SELECT count(*) INTO n FROM event_session_bookings b WHERE b.event_id=event_key AND b.session_id=old_session->>'id' AND irsal_session_booking_active(event_key,b.guest_id,b.admission_id);
    IF n>0 THEN
     SELECT value INTO session FROM jsonb_array_elements(config.draft->'sessions') WHERE value->>'id'=old_session->>'id';
     IF session IS NULL OR session->>'startsAt'<>old_session->>'startsAt' OR session->>'endsAt'<>old_session->>'endsAt' OR session->>'timeZone'<>old_session->>'timeZone' THEN RAISE EXCEPTION 'Booked sessions cannot be removed or rescheduled. Attendees must explicitly cancel their bookings first.' USING ERRCODE='P0001'; END IF;
     IF (session->>'capacity')::integer<n THEN RAISE EXCEPTION 'Capacity cannot be lower than the active booking count.' USING ERRCODE='P0001'; END IF;
    END IF;
   END LOOP;
   UPDATE event_sessions SET published=draft,published_revision=published_revision+1,revision=revision+1,updated_at=now() WHERE event_id=event_key;
  ELSIF input_value->>'action'='save' THEN
   UPDATE event_sessions SET draft=input_value->'draft',revision=revision+1,updated_at=now() WHERE event_id=event_key;
  ELSE RAISE EXCEPTION 'Unsupported schedule action.' USING ERRCODE='23514'; END IF;
 END IF;
 IF (SELECT count(*) FROM event_session_requests WHERE event_id=event_key AND subject_key='host:'||owner_key)>=10000 THEN RAISE EXCEPTION 'The schedule operation limit was reached.' USING ERRCODE='P0001'; END IF;
 INSERT INTO event_session_requests(event_id,subject_key,request_id,request_hash,result) VALUES(event_key,'host:'||owner_key,request_key,request_digest,'{}');
END $$;

CREATE FUNCTION irsal_read_attendee_sessions(event_key text,capability_kind text,capability_hash text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE identities jsonb; config event_sessions%ROWTYPE; sessions jsonb; bookings jsonb;
BEGIN
 identities:=irsal_session_tickets(event_key,capability_kind,capability_hash);
 SELECT * INTO config FROM event_sessions WHERE event_id=event_key FOR SHARE;
 IF config.published IS NULL OR NOT (config.published->>'enabled')::boolean OR (config.published->>'expiresAt')::timestamptz<=now() THEN
  RETURN jsonb_build_object('available',false,'publishedRevision',COALESCE(config.published_revision,0),'expiresAt',NULL,'sessions','[]'::jsonb,'tickets',identities->'tickets','bookings','[]'::jsonb,'legacyGroup',identities->'legacyGroup');
 END IF;
 SELECT COALESCE(jsonb_agg(s||jsonb_build_object('started',(s->>'startsAt')::timestamptz<=now(),'booked',(SELECT count(*) FROM event_session_bookings b WHERE b.event_id=event_key AND b.session_id=s->>'id' AND irsal_session_booking_active(event_key,b.guest_id,b.admission_id))) ORDER BY s->>'startsAt',s->>'id'),'[]'::jsonb) INTO sessions FROM jsonb_array_elements(config.published->'sessions') s;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('sessionId',b.session_id,'guestId',b.guest_id,'admissionId',b.admission_id) ORDER BY b.session_id,b.admission_id),'[]'::jsonb) INTO bookings FROM event_session_bookings b WHERE b.event_id=event_key AND EXISTS(SELECT 1 FROM jsonb_array_elements(identities->'tickets') t WHERE t->>'guestId'=b.guest_id AND t->>'admissionId'=b.admission_id);
 RETURN jsonb_build_object('available',true,'publishedRevision',config.published_revision,'expiresAt',config.published->>'expiresAt','sessions',sessions,'tickets',identities->'tickets','bookings',bookings,'legacyGroup',identities->'legacyGroup');
END $$;

CREATE FUNCTION irsal_book_session(event_key text,capability_kind text,capability_hash text,request_key text,request_digest text,input_value jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE identities jsonb; config event_sessions%ROWTYPE; prior event_session_requests%ROWTYPE; session jsonb; other jsonb; n integer; result_value jsonb; guest_key text:=input_value->>'guestId'; admission_key text:=input_value->>'admissionId'; session_key text:=input_value->>'sessionId';
BEGIN
 identities:=irsal_session_tickets(event_key,capability_kind,capability_hash);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(identities->'tickets') t WHERE t->>'guestId'=guest_key AND t->>'admissionId'=admission_key) THEN RAISE EXCEPTION 'Choose one of this registration''s active tickets.' USING ERRCODE='42501'; END IF;
 SELECT * INTO config FROM event_sessions WHERE event_id=event_key FOR UPDATE;
 IF config.published IS NULL OR NOT (config.published->>'enabled')::boolean OR (config.published->>'expiresAt')::timestamptz<=now() THEN RAISE EXCEPTION 'The reviewed agenda is unavailable or expired.' USING ERRCODE='P0001'; END IF;
 SELECT * INTO prior FROM event_session_requests WHERE event_id=event_key AND subject_key=identities->>'subject' AND request_id=request_key;
 IF FOUND THEN
  IF prior.request_hash<>request_digest THEN RAISE EXCEPTION 'This booking changed. Retry the original request.' USING ERRCODE='P0001'; END IF;
  RETURN prior.result;
 END IF;
 IF config.published_revision<>(input_value->>'publishedRevision')::integer THEN RAISE EXCEPTION 'The reviewed schedule changed. Refresh before booking or cancelling.' USING ERRCODE='P0001'; END IF;
 SELECT value INTO session FROM jsonb_array_elements(config.published->'sessions') WHERE value->>'id'=session_key;
 IF session IS NULL THEN RAISE EXCEPTION 'Choose a reviewed session.' USING ERRCODE='P0001'; END IF;
 IF (SELECT count(*) FROM event_session_requests WHERE event_id=event_key AND subject_key=identities->>'subject')>=500 THEN RAISE EXCEPTION 'This registration reached the 500 agenda-operation limit.' USING ERRCODE='P0001'; END IF;
 IF input_value->>'action'='book' THEN
  IF (session->>'startsAt')::timestamptz<=now() THEN RAISE EXCEPTION 'This session has already started.' USING ERRCODE='P0001'; END IF;
  IF EXISTS(SELECT 1 FROM event_session_bookings WHERE event_id=event_key AND guest_id=guest_key AND admission_id=admission_key AND session_id=session_key) THEN RAISE EXCEPTION 'This ticket already has this session.' USING ERRCODE='P0001'; END IF;
  FOR other IN SELECT s FROM event_session_bookings b JOIN LATERAL jsonb_array_elements(config.published->'sessions') s ON s->>'id'=b.session_id WHERE b.event_id=event_key AND b.guest_id=guest_key AND b.admission_id=admission_key LOOP
   IF (other->>'startsAt')::timestamptz<(session->>'endsAt')::timestamptz AND (session->>'startsAt')::timestamptz<(other->>'endsAt')::timestamptz THEN RAISE EXCEPTION 'This overlaps another session in this ticket''s agenda. Cancel that booking first.' USING ERRCODE='P0001'; END IF;
  END LOOP;
  SELECT count(*) INTO n FROM event_session_bookings b WHERE b.event_id=event_key AND b.session_id=session_key AND irsal_session_booking_active(event_key,b.guest_id,b.admission_id);
  IF n>=COALESCE((session->>'capacity')::integer,100000) THEN RAISE EXCEPTION 'This session is full.' USING ERRCODE='P0001'; END IF;
  IF (SELECT count(*) FROM event_session_bookings WHERE event_id=event_key)>=100000 THEN RAISE EXCEPTION 'This event reached the agenda booking limit.' USING ERRCODE='P0001'; END IF;
  INSERT INTO event_session_bookings(event_id,guest_id,admission_id,session_id) VALUES(event_key,guest_key,admission_key,session_key);
 ELSIF input_value->>'action'='cancel' THEN
  DELETE FROM event_session_bookings WHERE event_id=event_key AND guest_id=guest_key AND admission_id=admission_key AND session_id=session_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'This ticket has no booking for this session.' USING ERRCODE='P0001'; END IF;
 ELSE RAISE EXCEPTION 'Unsupported agenda action.' USING ERRCODE='23514'; END IF;
 result_value:=jsonb_build_object('action',input_value->>'action','sessionId',session_key,'guestId',guest_key,'admissionId',admission_key);
 INSERT INTO event_session_requests(event_id,subject_key,request_id,request_hash,result) VALUES(event_key,identities->>'subject',request_key,request_digest,result_value);
 RETURN result_value;
END $$;

DO $$ DECLARE role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['irsal_runtime','irsal_local_runtime'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON event_sessions,event_session_bookings,event_session_requests TO %I',role_name);
  END IF;
 END LOOP;
END $$;

-- Eligibility removal releases reservations permanently; restoring a ticket
-- does not silently recreate a place or revive an old personal agenda.
CREATE FUNCTION irsal_release_ineligible_session_bookings() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM event_session_bookings b WHERE b.guest_id=NEW.id AND
  (NEW.status<>'going' OR NOT (
   (jsonb_array_length(NEW.admissions)=0 AND NEW.party_size=1 AND b.admission_id=NEW.id)
   OR EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.admissions) a WHERE a->>'id'=b.admission_id)));
 RETURN NEW;
END $$;
CREATE TRIGGER event_guests_session_eligibility AFTER UPDATE OF status,admissions,party_size ON event_guests FOR EACH ROW EXECUTE FUNCTION irsal_release_ineligible_session_bookings();
CREATE FUNCTION irsal_release_unfulfilled_session_bookings() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state<>'paid' OR NOT NEW.fulfilled THEN
  DELETE FROM event_session_bookings b USING event_guests g WHERE b.guest_id=g.id AND g.order_id=NEW.order_id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER event_payments_session_eligibility AFTER UPDATE OF state,fulfilled ON event_payments FOR EACH ROW EXECUTE FUNCTION irsal_release_unfulfilled_session_bookings();
