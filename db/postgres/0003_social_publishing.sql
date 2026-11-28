-- Provider containers are explicitly owned; an account-wide provider key never
-- implies that every studio user can see every connected profile.
CREATE TABLE social_groups (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  provider_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  provision_started_at timestamptz,
  UNIQUE (id, owner_id),
  UNIQUE (provider_id, owner_id)
);
CREATE INDEX social_groups_owner ON social_groups(owner_id, created_at);
CREATE TRIGGER social_groups_enabled_owner BEFORE INSERT ON social_groups
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

CREATE TABLE social_accounts (
  id text NOT NULL,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  group_id text NOT NULL,
  payload jsonb NOT NULL,
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id),
  FOREIGN KEY (group_id, owner_id) REFERENCES social_groups(provider_id, owner_id) ON DELETE CASCADE
);
CREATE TRIGGER social_accounts_enabled_owner BEFORE INSERT OR UPDATE ON social_accounts
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

-- Reserve an OAuth platform slot while the user is in the provider window.
CREATE TABLE social_connection_intents (
  request_id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  group_id text NOT NULL,
  platform text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes',
  UNIQUE(group_id,platform),
  FOREIGN KEY(group_id,owner_id) REFERENCES social_groups(provider_id,owner_id) ON DELETE CASCADE
);
CREATE TRIGGER social_connection_intents_enabled_owner BEFORE INSERT ON social_connection_intents
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

CREATE TABLE social_batches (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  request_hash text NOT NULL,
  design_id text,
  source_revision integer NOT NULL,
  design_name text NOT NULL,
  campaign_name text,
  request_payload jsonb NOT NULL,
  sandbox boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id, request_id),
  UNIQUE(id, owner_id),
  FOREIGN KEY (design_id, owner_id) REFERENCES campaigns(id, owner_id) ON DELETE SET NULL (design_id)
);
CREATE INDEX social_batches_owner_created ON social_batches(owner_id, created_at DESC, id);
CREATE TRIGGER social_batches_enabled_owner BEFORE INSERT ON social_batches
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

CREATE TABLE social_deliveries (
  id text PRIMARY KEY,
  batch_id text NOT NULL,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN
    ('queued','submitting','scheduled','publishing','retrying','published','inbox','failed','unconfirmed','cancelling','cancelled','deleted')),
  scheduled_at timestamptz,
  provider_post_id text,
  provider_request jsonb,
  idempotency_key text NOT NULL UNIQUE,
  first_attempt_at timestamptz,
  lease_token text,
  lease_until timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  error text,
  permalink text,
  published_at timestamptz,
  last_synced_at timestamptz,
  stats_synced_at timestamptz,
  cancel_requested_at timestamptz,
  retry_request_id text,
  attempt_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id, owner_id),
  FOREIGN KEY(batch_id,owner_id) REFERENCES social_batches(id,owner_id) ON DELETE CASCADE
);
CREATE INDEX social_deliveries_owner_created ON social_deliveries(owner_id, created_at DESC, id);
CREATE INDEX social_deliveries_batch ON social_deliveries(batch_id, owner_id);
CREATE INDEX social_deliveries_provider ON social_deliveries(provider_post_id);
CREATE INDEX social_deliveries_dispatch ON social_deliveries(next_attempt_at)
  WHERE status IN ('queued','submitting','unconfirmed','cancelling');
CREATE INDEX social_deliveries_sync ON social_deliveries(last_synced_at)
  WHERE provider_post_id IS NOT NULL AND status IN ('scheduled','publishing','retrying');
CREATE TRIGGER social_deliveries_enabled_owner BEFORE INSERT ON social_deliveries
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

CREATE TABLE social_stats (
  delivery_id text NOT NULL,
  owner_id text NOT NULL,
  recorded_at timestamptz NOT NULL,
  metrics jsonb NOT NULL,
  raw_stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY(delivery_id, recorded_at),
  FOREIGN KEY(delivery_id,owner_id) REFERENCES social_deliveries(id,owner_id) ON DELETE CASCADE
);
CREATE INDEX social_stats_owner ON social_stats(owner_id, recorded_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON
      public.social_groups, public.social_accounts, public.social_connection_intents, public.social_batches,
      public.social_deliveries, public.social_stats TO irsal_runtime;
  END IF;
END
$$;
