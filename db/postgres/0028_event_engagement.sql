CREATE TABLE event_engagement (
  event_id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  draft jsonb NOT NULL CHECK(jsonb_typeof(draft)='object'),
  published jsonb CHECK(published IS NULL OR jsonb_typeof(published)='object'),
  published_revision integer NOT NULL DEFAULT 0 CHECK(published_revision BETWEEN 0 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id,owner_id),
  FOREIGN KEY(event_id,owner_id) REFERENCES campaigns(id,owner_id) ON DELETE CASCADE
);
CREATE TRIGGER event_engagement_enabled_owner BEFORE INSERT OR UPDATE ON event_engagement FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_engagement_active_event BEFORE INSERT OR UPDATE ON event_engagement FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();
CREATE TABLE event_engagement_publications (
  event_id text NOT NULL REFERENCES event_engagement(event_id) ON DELETE CASCADE,
  round integer NOT NULL CHECK(round BETWEEN 1 AND 100),
  snapshot jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(event_id,round)
);
CREATE TABLE event_engagement_responses (
  id text PRIMARY KEY,
  event_id text NOT NULL,
  owner_id text NOT NULL,
  order_id text REFERENCES event_orders(id) ON DELETE CASCADE,
  rsvp_id text REFERENCES event_guests(id) ON DELETE CASCADE,
  subject_key text NOT NULL,
  round integer NOT NULL CHECK(round>0),
  poll_id text NOT NULL,
  answer text NOT NULL CHECK(length(btrim(answer)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK((order_id IS NULL) <> (rsvp_id IS NULL)),
  UNIQUE(event_id,subject_key,round,poll_id),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_engagement(event_id,owner_id) ON DELETE CASCADE
);
CREATE INDEX event_engagement_response_counts ON event_engagement_responses(event_id,round,poll_id,answer);
CREATE INDEX event_engagement_response_history ON event_engagement_responses(owner_id,event_id,round,created_at,id);
CREATE TABLE event_engagement_questions (
  id text PRIMARY KEY,
  event_id text NOT NULL,
  owner_id text NOT NULL,
  order_id text REFERENCES event_orders(id) ON DELETE CASCADE,
  rsvp_id text REFERENCES event_guests(id) ON DELETE CASCADE,
  subject_key text NOT NULL,
  round integer NOT NULL CHECK(round>0),
  question text NOT NULL CHECK(length(btrim(question)) BETWEEN 1 AND 1000),
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  public_question text NOT NULL DEFAULT '' CHECK(length(public_question)<=1000),
  answer text NOT NULL DEFAULT '' CHECK(length(answer)<=2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK((order_id IS NULL) <> (rsvp_id IS NULL)),
  CHECK(status<>'approved' OR (length(btrim(public_question))>0 AND length(btrim(answer))>0)),
  CHECK(status<>'rejected' OR (public_question='' AND answer='')),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_engagement(event_id,owner_id) ON DELETE CASCADE
);
CREATE INDEX event_engagement_question_inbox ON event_engagement_questions(owner_id,event_id,created_at,id);
CREATE TABLE event_engagement_requests (
  event_id text NOT NULL,
  owner_id text NOT NULL,
  order_id text REFERENCES event_orders(id) ON DELETE CASCADE,
  rsvp_id text REFERENCES event_guests(id) ON DELETE CASCADE,
  subject_key text NOT NULL,
  request_id text NOT NULL,
  request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(event_id,subject_key,request_id),
  CHECK((order_id IS NULL) <> (rsvp_id IS NULL)),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_engagement(event_id,owner_id) ON DELETE CASCADE
);
CREATE TABLE event_engagement_host_requests (
  event_id text NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(event_id,request_id)
);

CREATE FUNCTION irsal_write_engagement(event_key text,owner_key text,request_key text,request_digest text,input_value jsonb)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE config event_engagement%ROWTYPE; q event_engagement_questions%ROWTYPE; prior text; next_status text; expected integer:=(input_value->>'revision')::integer;
BEGIN
  PERFORM 1 FROM studio_users WHERE id=owner_key AND enabled=1 FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM campaign_groups g JOIN campaigns c ON c.group_id=g.id AND c.owner_id=g.owner_id WHERE c.id=event_key AND c.owner_id=owner_key AND g.archived=0 FOR SHARE OF g;
  IF NOT FOUND THEN RAISE EXCEPTION 'An active owned organization is required.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM campaigns WHERE id=event_key AND owner_id=owner_key AND NOT COALESCE((payload->>'archived')::boolean,false) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable or archived.' USING ERRCODE='42501'; END IF;
  SELECT request_hash INTO prior FROM event_engagement_host_requests WHERE event_id=event_key AND request_id=request_key;
  IF FOUND THEN
    IF prior<>request_digest THEN RAISE EXCEPTION 'This operation changed. Retry the original request.' USING ERRCODE='P0001'; END IF;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM event_engagement_host_requests WHERE event_id=event_key)>=10000 THEN RAISE EXCEPTION 'The hub operation limit was reached.' USING ERRCODE='P0001'; END IF;
  SELECT * INTO config FROM event_engagement WHERE event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF input_value->>'action'='moderate' THEN
    SELECT * INTO q FROM event_engagement_questions WHERE id=input_value->>'questionId' AND event_id=event_key AND owner_id=owner_key FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Question unavailable.' USING ERRCODE='P0002'; END IF;
    IF q.revision<>expected THEN RAISE EXCEPTION 'This question changed. Reload before reviewing.' USING ERRCODE='P0001'; END IF;
    next_status:=CASE input_value->>'decision' WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE NULL END;
    IF next_status IS NULL THEN RAISE EXCEPTION 'Invalid moderation decision.' USING ERRCODE='23514'; END IF;
    UPDATE event_engagement_questions SET status=next_status,public_question=input_value->>'publicQuestion',answer=input_value->>'answer',revision=revision+1 WHERE id=q.id;
  ELSIF input_value->>'action' IN ('save','publish') THEN
    IF config.event_id IS NULL THEN
      IF expected<>0 OR input_value->>'action'='publish' THEN RAISE EXCEPTION 'Save and review the current hub before publishing.' USING ERRCODE='P0001'; END IF;
      INSERT INTO event_engagement(event_id,owner_id,draft) VALUES(event_key,owner_key,input_value->'draft');
    ELSE
      IF config.revision<>expected THEN RAISE EXCEPTION 'The hub changed. Reload before saving or publishing.' USING ERRCODE='P0001'; END IF;
      IF input_value->>'action'='publish' THEN
        IF config.published_revision>=100 THEN RAISE EXCEPTION 'The 100 response-round limit was reached.' USING ERRCODE='P0001'; END IF;
        IF config.draft<>input_value->'draft' THEN RAISE EXCEPTION 'Save and review these exact details before publishing.' USING ERRCODE='P0001'; END IF;
        PERFORM 1 FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key AND state<>'draft' AND snapshot IS NOT NULL FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Publish the reviewed event page first.' USING ERRCODE='P0001'; END IF;
        IF (config.draft->>'expiresAt')::timestamptz<=now() THEN RAISE EXCEPTION 'Choose a future hub expiry before publishing.' USING ERRCODE='P0001'; END IF;
        UPDATE event_engagement SET published=draft,published_revision=published_revision+1,revision=revision+1,updated_at=now() WHERE event_id=event_key RETURNING * INTO config;
        INSERT INTO event_engagement_publications(event_id,round,snapshot) VALUES(event_key,config.published_revision,config.published);
      ELSE
        UPDATE event_engagement SET draft=input_value->'draft',revision=revision+1,updated_at=now() WHERE event_id=event_key;
      END IF;
    END IF;
  ELSE RAISE EXCEPTION 'Unsupported hub action.' USING ERRCODE='23514'; END IF;
  INSERT INTO event_engagement_host_requests(event_id,owner_id,request_id,request_hash) VALUES(event_key,owner_key,request_key,request_digest);
END $$;

CREATE FUNCTION irsal_engagement_subject(event_key text,capability_kind text,capability_hash text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE owner_key text; subject_id text;
BEGIN
  SELECT owner_id INTO owner_key FROM campaigns WHERE id=event_key;
  PERFORM 1 FROM studio_users WHERE id=owner_key AND enabled=1 FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM campaign_groups g JOIN campaigns c ON c.group_id=g.id AND c.owner_id=g.owner_id WHERE c.id=event_key AND c.owner_id=owner_key AND g.archived=0 FOR SHARE OF g;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM campaigns WHERE id=event_key AND owner_id=owner_key AND NOT COALESCE((payload->>'archived')::boolean,false) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key AND state<>'draft' AND snapshot IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event unavailable.' USING ERRCODE='42501'; END IF;
  IF capability_kind='order' THEN
    SELECT id INTO subject_id FROM event_orders WHERE event_id=event_key AND owner_id=owner_key AND manage_hash=capability_hash FOR SHARE;
    IF subject_id IS NOT NULL THEN
      PERFORM 1 FROM event_payments WHERE order_id=subject_id FOR SHARE;
      IF EXISTS(SELECT 1 FROM event_payments WHERE order_id=subject_id AND (state<>'paid' OR NOT fulfilled)) THEN subject_id:=NULL; END IF;
      PERFORM 1 FROM event_guests WHERE event_id=event_key AND owner_id=owner_key AND order_id=subject_id AND status='going' FOR SHARE;
      IF NOT FOUND THEN subject_id:=NULL; END IF;
    END IF;
  ELSIF capability_kind='rsvp' THEN
    SELECT id INTO subject_id FROM event_guests WHERE event_id=event_key AND owner_id=owner_key AND manage_hash=capability_hash AND status='going' AND order_id IS NULL FOR SHARE;
  END IF;
  IF subject_id IS NULL THEN RAISE EXCEPTION 'A confirmed private registration is required.' USING ERRCODE='42501'; END IF;
  RETURN capability_kind||':'||subject_id;
END $$;

CREATE FUNCTION irsal_engagement_submit(event_key text,capability_kind text,capability_hash text,request_key text,request_digest text,input_value jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE config event_engagement%ROWTYPE; subject text; order_key text; guest_key text; prior event_engagement_requests%ROWTYPE; poll jsonb; result_value jsonb; row_id text:=gen_random_uuid()::text;
BEGIN
  subject:=irsal_engagement_subject(event_key,capability_kind,capability_hash);
  IF capability_kind='order' THEN order_key:=substr(subject,7); ELSE guest_key:=substr(subject,6); END IF;
  SELECT * INTO config FROM event_engagement WHERE event_id=event_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The attendee hub is not available.' USING ERRCODE='P0001'; END IF;
  SELECT * INTO prior FROM event_engagement_requests WHERE event_id=event_key AND subject_key=subject AND request_id=request_key;
  IF FOUND THEN
    IF prior.request_hash<>request_digest THEN RAISE EXCEPTION 'This submission changed. Retry the original request.' USING ERRCODE='P0001'; END IF;
    RETURN prior.result;
  END IF;
  IF config.published IS NULL OR NOT COALESCE((config.published->>'enabled')::boolean,false) OR config.published_revision<>(input_value->>'round')::integer OR (config.published->>'expiresAt')::timestamptz<=now() THEN
    RAISE EXCEPTION 'The published hub changed or expired. Refresh before submitting.' USING ERRCODE='P0001';
  END IF;
  IF input_value->>'action'='respond' THEN
    SELECT value INTO poll FROM jsonb_array_elements(config.published->'polls') WHERE value->>'id'=input_value->>'pollId';
    IF poll IS NULL OR NOT COALESCE((poll->>'open')::boolean,false) THEN RAISE EXCEPTION 'This question is not accepting responses.' USING ERRCODE='P0001'; END IF;
    IF poll->>'kind'='choice' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(poll->'options') o WHERE o->>'id'=input_value->>'answer') THEN RAISE EXCEPTION 'Choose a published option.' USING ERRCODE='P0001'; END IF;
    IF EXISTS(SELECT 1 FROM event_engagement_responses WHERE event_id=event_key AND subject_key=subject AND round=config.published_revision AND poll_id=poll->>'id') THEN RAISE EXCEPTION 'This registration already responded to this question.' USING ERRCODE='P0001'; END IF;
    IF (SELECT count(*) FROM event_engagement_responses WHERE event_id=event_key AND round=config.published_revision)>=80000 THEN RAISE EXCEPTION 'This response round is full.' USING ERRCODE='P0001'; END IF;
    INSERT INTO event_engagement_responses(id,event_id,owner_id,order_id,rsvp_id,subject_key,round,poll_id,answer) VALUES(row_id,event_key,config.owner_id,order_key,guest_key,subject,config.published_revision,poll->>'id',input_value->>'answer');
  ELSIF input_value->>'action'='question' THEN
    IF NOT COALESCE((config.published->>'qaEnabled')::boolean,false) THEN RAISE EXCEPTION 'Questions are closed.' USING ERRCODE='P0001'; END IF;
    IF EXISTS(SELECT 1 FROM event_engagement_questions WHERE event_id=event_key AND subject_key=subject AND round=config.published_revision AND question=input_value->>'question') THEN RAISE EXCEPTION 'This registration already submitted that question.' USING ERRCODE='P0001'; END IF;
    IF (SELECT count(*) FROM event_engagement_questions WHERE event_id=event_key AND subject_key=subject)>=5 THEN RAISE EXCEPTION 'This registration has reached the five-question limit.' USING ERRCODE='P0001'; END IF;
    IF (SELECT count(*) FROM event_engagement_questions WHERE event_id=event_key)>=500 THEN RAISE EXCEPTION 'The question inbox is full.' USING ERRCODE='P0001'; END IF;
    INSERT INTO event_engagement_questions(id,event_id,owner_id,order_id,rsvp_id,subject_key,round,question) VALUES(row_id,event_key,config.owner_id,order_key,guest_key,subject,config.published_revision,input_value->>'question');
  ELSE RAISE EXCEPTION 'Unsupported attendee action.' USING ERRCODE='23514'; END IF;
  result_value:=jsonb_build_object('id',row_id,'round',config.published_revision,'action',input_value->>'action');
  INSERT INTO event_engagement_requests(event_id,owner_id,order_id,rsvp_id,subject_key,request_id,request_hash,result) VALUES(event_key,config.owner_id,order_key,guest_key,subject,request_key,request_digest,result_value);
  RETURN result_value;
END $$;

CREATE FUNCTION irsal_read_engagement(event_key text,capability_kind text,capability_hash text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE config event_engagement%ROWTYPE; subject text; polls jsonb:='[]'::jsonb; poll jsonb; counts jsonb; response_text text; public_questions jsonb; own_questions jsonb;
BEGIN
  subject:=irsal_engagement_subject(event_key,capability_kind,capability_hash);
  SELECT * INTO config FROM event_engagement WHERE event_id=event_key FOR SHARE;
  IF config.published IS NULL OR NOT COALESCE((config.published->>'enabled')::boolean,false) OR (config.published->>'expiresAt')::timestamptz<=now() THEN
    RETURN jsonb_build_object('available',false,'round',COALESCE(config.published_revision,0),'expiresAt',NULL,'resources','[]'::jsonb,'polls','[]'::jsonb,'qaEnabled',false,'questions','[]'::jsonb,'ownQuestions','[]'::jsonb);
  END IF;
  FOR poll IN SELECT value FROM jsonb_array_elements(config.published->'polls') LOOP
    SELECT answer INTO response_text FROM event_engagement_responses WHERE event_id=event_key AND subject_key=subject AND round=config.published_revision AND poll_id=poll->>'id';
    counts:=NULL;
    IF poll->>'kind'='choice' AND COALESCE((poll->>'showResults')::boolean,false) THEN
      SELECT jsonb_agg(jsonb_build_object('optionId',o->>'id','count',(SELECT count(*) FROM event_engagement_responses r WHERE r.event_id=event_key AND r.round=config.published_revision AND r.poll_id=poll->>'id' AND r.answer=o->>'id' AND (EXISTS(SELECT 1 FROM event_guests g WHERE g.id=r.rsvp_id AND g.status='going') OR EXISTS(SELECT 1 FROM event_guests g WHERE g.order_id=r.order_id AND g.status='going'))))) INTO counts FROM jsonb_array_elements(poll->'options') o;
    END IF;
    polls:=polls||jsonb_build_array(poll||jsonb_build_object('response',response_text,'results',counts));
  END LOOP;
  IF COALESCE((config.published->>'qaEnabled')::boolean,false) THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'question',public_question,'answer',answer) ORDER BY created_at,id),'[]'::jsonb) INTO public_questions FROM event_engagement_questions q WHERE event_id=event_key AND round=config.published_revision AND status='approved' AND (EXISTS(SELECT 1 FROM event_guests g WHERE g.id=q.rsvp_id AND g.status='going') OR EXISTS(SELECT 1 FROM event_guests g WHERE g.order_id=q.order_id AND g.status='going'));
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'revision',revision,'round',round,'question',question,'status',status,'publicQuestion',public_question,'answer',answer) ORDER BY created_at,id),'[]'::jsonb) INTO own_questions FROM event_engagement_questions WHERE event_id=event_key AND subject_key=subject;
  END IF;
  RETURN jsonb_build_object('available',true,'round',config.published_revision,'expiresAt',config.published->'expiresAt','resources',config.published->'resources','polls',polls,'qaEnabled',config.published->'qaEnabled','questions',COALESCE(public_questions,'[]'::jsonb),'ownQuestions',COALESCE(own_questions,'[]'::jsonb));
END $$;

DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['irsal_runtime','irsal_local_runtime'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON event_engagement,event_engagement_publications,event_engagement_responses,event_engagement_questions,event_engagement_requests,event_engagement_host_requests TO %I',role_name);
    END IF;
  END LOOP;
END $$;
