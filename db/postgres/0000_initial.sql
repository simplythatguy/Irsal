CREATE TABLE studio_users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  workos_id text UNIQUE,
  enabled integer NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  avatar_key text
);
CREATE TABLE auth_rate_limits (
  key text PRIMARY KEY,
  "window" bigint NOT NULL,
  count integer NOT NULL,
  expires_at bigint NOT NULL
);
CREATE INDEX auth_rate_limits_expiry ON auth_rate_limits (expires_at);
CREATE TABLE campaign_groups (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  name text NOT NULL,
  brand_brief text NOT NULL DEFAULT '',
  pinned integer NOT NULL DEFAULT 0,
  archived integer NOT NULL DEFAULT 0,
  revision integer NOT NULL DEFAULT 1,
  updated_at text NOT NULL,
  UNIQUE (id, owner_id)
);
CREATE INDEX campaign_groups_owner_updated ON campaign_groups (owner_id, pinned DESC, updated_at DESC, id DESC);

-- Stored summaries keep sidebar reads independent of large, TOASTed documents.
CREATE FUNCTION irsal_design_summary(p jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_build_object(
    'pinned', COALESCE((p->>'pinned')::boolean, false)::integer,
    'archived', COALESCE((p->>'archived')::boolean, false)::integer,
    'settled', COALESCE((p->>'settled')::boolean, false)::integer,
    'draft', (COALESCE(jsonb_array_length(p#>'{document,layers}'),0)=0 AND
      NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(p->'canvases','[]')) c
        WHERE COALESCE(jsonb_array_length(c#>'{document,layers}'),0)>0))::integer,
    'preview', left(COALESCE(NULLIF(p->>'composerDraft',''),NULLIF(p->>'brief',''),'Ready to edit'),300),
    'thumbnail', p#>>'{document,artDirection,artworkUrl}',
    'background', p#>>'{document,background}'
  )
$$;
CREATE TABLE campaigns (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  name text NOT NULL,
  group_id text,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  summary jsonb GENERATED ALWAYS AS (irsal_design_summary(payload)) STORED,
  revision integer NOT NULL DEFAULT 1,
  updated_at text NOT NULL,
  FOREIGN KEY (group_id, owner_id) REFERENCES campaign_groups(id, owner_id) ON DELETE SET NULL (group_id)
);
CREATE INDEX campaigns_owner_updated ON campaigns (owner_id, updated_at DESC, id DESC);
CREATE INDEX campaigns_group_updated ON campaigns (group_id, owner_id, updated_at DESC);
CREATE TABLE revisions (
  id text PRIMARY KEY,
  campaign_id text NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  payload jsonb NOT NULL,
  created_at text NOT NULL,
  UNIQUE (campaign_id, revision)
);
CREATE TABLE stored_assets (
  key text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id),
  bytes bigint NOT NULL DEFAULT 0,
  state text NOT NULL CHECK (state IN ('pending','ready')),
  lease_until timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stored_assets_owner_key ON stored_assets (owner_id, key);
CREATE INDEX stored_assets_pending ON stored_assets (lease_until) WHERE state='pending';
CREATE TABLE account_deletion_jobs (
  owner_id text PRIMARY KEY REFERENCES studio_users(id),
  workos_id text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  lease_token text,
  lease_until timestamptz
);
CREATE INDEX account_deletion_jobs_due ON account_deletion_jobs (next_attempt_at);
CREATE TABLE account_exit_feedback (
  id text PRIMARY KEY,
  reasons jsonb NOT NULL,
  other text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Serialize writes with account closure. Long-running requests cannot recreate
-- a deleted user's records after their session was initially authenticated.
CREATE FUNCTION irsal_require_enabled_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM studio_users WHERE id=NEW.owner_id AND enabled=1 FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account is not enabled' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER campaigns_enabled_owner BEFORE INSERT OR UPDATE ON campaigns
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER campaign_groups_enabled_owner BEFORE INSERT OR UPDATE ON campaign_groups
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER stored_assets_enabled_owner BEFORE INSERT ON stored_assets
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
