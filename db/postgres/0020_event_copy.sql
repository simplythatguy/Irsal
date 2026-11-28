-- Keep request metadata after either event is removed. An exact lost-response
-- retry can find its destination, but must never recreate a deleted event.
CREATE TABLE event_copy_requests (
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  source_event_id text NOT NULL,
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  new_event_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,request_id)
);
CREATE TRIGGER event_copy_requests_enabled_owner BEFORE INSERT ON event_copy_requests
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

CREATE FUNCTION irsal_copy_event(
  copy_owner text,
  copy_source text,
  copy_request text,
  copy_hash text,
  expected_revisions jsonb,
  copied_campaign jsonb,
  copied_plan jsonb,
  copied_ticketing jsonb,
  copied_slug text,
  copied_assets text[]
) RETURNS TABLE(campaign jsonb,replayed boolean) LANGUAGE plpgsql AS $$
DECLARE
  receipt event_copy_requests%ROWTYPE;
  source_row campaigns%ROWTYPE;
  result_row campaigns%ROWTYPE;
  plan_row event_plans%ROWTYPE;
  registration_row event_registrations%ROWTYPE;
  asset_key text;
BEGIN
  PERFORM 1 FROM studio_users WHERE id=copy_owner AND enabled=1 FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This account is no longer available.' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(copy_owner || ':' || copy_request,0));
  SELECT * INTO receipt FROM event_copy_requests WHERE owner_id=copy_owner AND request_id=copy_request;
  IF FOUND THEN
    IF receipt.source_event_id<>copy_source OR receipt.request_hash IS DISTINCT FROM copy_hash THEN
      RAISE EXCEPTION 'This copy request was already used with different details.' USING ERRCODE='P0001';
    END IF;
    SELECT * INTO result_row FROM campaigns WHERE id=receipt.new_event_id AND owner_id=copy_owner FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'The copied event was deleted. Start a new copy instead.' USING ERRCODE='P0001'; END IF;
    RETURN QUERY SELECT result_row.payload || jsonb_build_object('id',result_row.id,'campaignId',result_row.group_id,'revision',result_row.revision,'updatedAt',result_row.updated_at),true;
    RETURN;
  END IF;
  -- The first read only resolves a previous request. Preparation and asset HEAD
  -- checks happen outside the transaction; the second call repeats every guard.
  IF copied_campaign IS NULL THEN RETURN; END IF;
  SELECT * INTO source_row FROM campaigns WHERE id=copy_source AND owner_id=copy_owner FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event not found.' USING ERRCODE='P0002'; END IF;
  IF COALESCE((source_row.payload->>'archived')::boolean,false) THEN
    RAISE EXCEPTION 'Restore this event before copying it.' USING ERRCODE='P0001';
  END IF;
  IF source_row.revision<>(expected_revisions->>'event')::integer THEN
    RAISE EXCEPTION 'This event setup changed. Refresh the copy review and try again.' USING ERRCODE='P0001';
  END IF;
  PERFORM 1 FROM campaign_groups WHERE id=source_row.group_id AND owner_id=copy_owner AND archived=0 FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active owned organization before copying this event.' USING ERRCODE='P0001'; END IF;
  IF source_row.team_id IS NOT NULL THEN
    PERFORM 1 FROM event_teams WHERE id=source_row.team_id AND organization_id=source_row.group_id AND owner_id=copy_owner FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'This event team is no longer available in its organization.' USING ERRCODE='P0001'; END IF;
  END IF;
  IF copied_campaign->>'campaignId' IS DISTINCT FROM source_row.group_id OR copied_campaign->>'teamId' IS DISTINCT FROM source_row.team_id THEN
    RAISE EXCEPTION 'This event organization or team changed. Refresh the copy review.' USING ERRCODE='P0001';
  END IF;
  -- FOR UPDATE also blocks new generation rows through their parent FK lock.
  IF EXISTS(SELECT 1 FROM generation_jobs WHERE design_id=copy_source AND owner_id=copy_owner AND consumed_at IS NULL) THEN
    RAISE EXCEPTION 'Finish or recover this event''s poster request before copying it.' USING ERRCODE='P0001';
  END IF;
  SELECT * INTO plan_row FROM event_plans WHERE event_id=copy_source AND owner_id=copy_owner FOR UPDATE;
  SELECT * INTO registration_row FROM event_registrations WHERE event_id=copy_source AND owner_id=copy_owner FOR UPDATE;
  IF COALESCE(plan_row.revision,0)<>(expected_revisions->>'plan')::integer
    OR COALESCE(registration_row.revision,0)<>(expected_revisions->>'registration')::integer
    OR COALESCE(registration_row.ticketing_revision,0)<>(expected_revisions->>'ticketing')::integer THEN
    RAISE EXCEPTION 'This event setup changed. Refresh the copy review and try again.' USING ERRCODE='P0001';
  END IF;
  FOREACH asset_key IN ARRAY copied_assets LOOP
    PERFORM 1 FROM stored_assets WHERE key=asset_key AND owner_id=copy_owner AND state='ready' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Image not found or still being saved.' USING ERRCODE='P0002'; END IF;
  END LOOP;
  INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at)
    VALUES(copied_campaign->>'id',copy_owner,copied_campaign->>'name',source_row.group_id,copied_campaign,1,copied_campaign->>'updatedAt');
  INSERT INTO revisions(id,campaign_id,revision,payload,created_at)
    VALUES(gen_random_uuid()::text,copied_campaign->>'id',1,copied_campaign,copied_campaign->>'updatedAt');
  INSERT INTO event_plans(event_id,owner_id,payload)
    VALUES(copied_campaign->>'id',copy_owner,copied_plan);
  INSERT INTO event_registrations(event_id,owner_id,slug,capacity,ticketing,ticketing_revision)
    VALUES(copied_campaign->>'id',copy_owner,copied_slug,registration_row.capacity,copied_ticketing,1);
  INSERT INTO event_copy_requests(owner_id,request_id,source_event_id,request_hash,new_event_id)
    VALUES(copy_owner,copy_request,copy_source,copy_hash,copied_campaign->>'id');
  RETURN QUERY SELECT copied_campaign,false;
END $$;

REVOKE ALL ON TABLE event_copy_requests FROM PUBLIC;
REVOKE ALL ON FUNCTION irsal_copy_event(text,text,text,text,jsonb,jsonb,jsonb,jsonb,text,text[]) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    GRANT SELECT,INSERT ON event_copy_requests TO irsal_runtime;
    GRANT EXECUTE ON FUNCTION irsal_copy_event(text,text,text,text,jsonb,jsonb,jsonb,jsonb,text,text[]) TO irsal_runtime;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN
    GRANT SELECT,INSERT ON event_copy_requests TO irsal_local_runtime;
    GRANT EXECUTE ON FUNCTION irsal_copy_event(text,text,text,text,jsonb,jsonb,jsonb,jsonb,text,text[]) TO irsal_local_runtime;
  END IF;
END $$;
