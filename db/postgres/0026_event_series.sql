-- A bounded creation receipt survives source/destination deletion. Instance
-- membership itself follows event deletion; replay never recreates a member.
CREATE TABLE event_series (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  source_event_id text NOT NULL,
  request_id text NOT NULL,
  request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 150),
  mode text NOT NULL CHECK(mode IN ('dates','timed-entry')),
  event_ids jsonb NOT NULL CHECK(jsonb_array_length(event_ids) BETWEEN 1 AND 24),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,request_id), UNIQUE(id,owner_id)
);
CREATE INDEX event_series_source ON event_series(owner_id,source_event_id,created_at DESC);
CREATE TABLE event_series_instances (
  event_id text PRIMARY KEY,
  owner_id text NOT NULL,
  series_id text NOT NULL,
  ordinal integer NOT NULL CHECK(ordinal BETWEEN 1 AND 24),
  UNIQUE(series_id,ordinal),
  FOREIGN KEY(series_id,owner_id) REFERENCES event_series(id,owner_id) ON DELETE CASCADE,
  FOREIGN KEY(event_id,owner_id) REFERENCES campaigns(id,owner_id) ON DELETE CASCADE
);
CREATE INDEX event_series_members ON event_series_instances(series_id,owner_id,ordinal);
CREATE TRIGGER event_series_enabled_owner BEFORE INSERT ON event_series
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_series_instances_enabled_owner BEFORE INSERT ON event_series_instances
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_series_instances_active BEFORE INSERT ON event_series_instances
FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();

CREATE FUNCTION irsal_create_event_series(
  series_owner text, series_source text, series_request text, series_hash text,
  expected_revisions jsonb, series_title text, series_mode text,
  next_series_id text, setups jsonb
) RETURNS TABLE(series_id text,event_ids jsonb,replayed boolean) LANGUAGE plpgsql AS $$
DECLARE
  receipt event_series%ROWTYPE;
  setup jsonb;
  ids jsonb := '[]'::jsonb;
  destination text;
  ordinal integer := 0;
BEGIN
  PERFORM 1 FROM studio_users WHERE id=series_owner AND enabled=1 FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This account is no longer available.' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(series_owner || ':series:' || series_request,0));
  SELECT * INTO receipt FROM event_series WHERE owner_id=series_owner AND request_id=series_request;
  IF FOUND THEN
    IF receipt.source_event_id<>series_source OR receipt.request_hash IS DISTINCT FROM series_hash THEN
      RAISE EXCEPTION 'This series request was already used with different details.' USING ERRCODE='P0001';
    END IF;
    FOR destination IN SELECT jsonb_array_elements_text(receipt.event_ids) LOOP
      PERFORM 1 FROM campaigns WHERE id=destination AND owner_id=series_owner FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'An instance from this request was deleted. Start a new reviewed series instead.' USING ERRCODE='P0001'; END IF;
    END LOOP;
    RETURN QUERY SELECT receipt.id,receipt.event_ids,true;
    RETURN;
  END IF;
  IF setups IS NULL THEN RETURN; END IF;
  IF jsonb_typeof(setups)<>'array' OR jsonb_array_length(setups) NOT BETWEEN 1 AND 24 THEN
    RAISE EXCEPTION 'Review 1 to 24 event instances.' USING ERRCODE='P0001';
  END IF;
  FOR setup IN SELECT value FROM jsonb_array_elements(setups) LOOP
    PERFORM * FROM irsal_copy_event(series_owner,series_source,setup->>'requestId',setup->>'requestHash',expected_revisions,
      setup->'campaign',setup->'plan',setup->'ticketing',setup->>'slug',ARRAY(SELECT jsonb_array_elements_text(setup->'assets')));
    ids := ids || jsonb_build_array(setup#>>'{campaign,id}');
  END LOOP;
  INSERT INTO event_series(id,owner_id,source_event_id,request_id,request_hash,title,mode,event_ids)
    VALUES(next_series_id,series_owner,series_source,series_request,series_hash,series_title,series_mode,ids);
  FOR destination IN SELECT jsonb_array_elements_text(ids) LOOP
    ordinal := ordinal + 1;
    INSERT INTO event_series_instances(event_id,owner_id,series_id,ordinal) VALUES(destination,series_owner,next_series_id,ordinal);
  END LOOP;
  RETURN QUERY SELECT next_series_id,ids,false;
END $$;
REVOKE ALL ON event_series,event_series_instances FROM PUBLIC;
REVOKE ALL ON FUNCTION irsal_create_event_series(text,text,text,text,jsonb,text,text,text,jsonb) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    GRANT SELECT,INSERT ON event_series,event_series_instances TO irsal_runtime;
    GRANT EXECUTE ON FUNCTION irsal_create_event_series(text,text,text,text,jsonb,text,text,text,jsonb) TO irsal_runtime;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN
    GRANT SELECT,INSERT ON event_series,event_series_instances TO irsal_local_runtime;
    GRANT EXECUTE ON FUNCTION irsal_create_event_series(text,text,text,text,jsonb,text,text,text,jsonb) TO irsal_local_runtime;
  END IF;
END $$;
