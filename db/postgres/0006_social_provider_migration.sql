-- Existing receipts and connections remain attached to their original provider.
ALTER TABLE social_groups ADD COLUMN provider text NOT NULL DEFAULT 'postproxy'
  CHECK (provider IN ('postproxy','zernio'));
CREATE INDEX social_groups_owner_provider ON social_groups(owner_id,provider);
ALTER TABLE social_deliveries ADD COLUMN retry_submitted_at timestamptz;

-- A generic durable ledger for inbox/automation writes. An ambiguous message
-- send is never automatically repeated: inbox idempotency stores 2xx only.
CREATE TABLE social_operations (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  kind text NOT NULL,
  account_id text NOT NULL,
  resource_id text NOT NULL,
  request_hash text NOT NULL,
  request_payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK(status IN ('queued','sending','accepted','failed','unconfirmed')),
  response_payload jsonb,
  error text,
  attempted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,request_id)
);
CREATE UNIQUE INDEX social_operations_one_send ON social_operations(owner_id,account_id,resource_id) WHERE status='sending';
CREATE INDEX social_operations_owner_created ON social_operations(owner_id,created_at DESC);
CREATE TRIGGER social_operations_enabled_owner BEFORE INSERT OR UPDATE ON social_operations
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

CREATE TABLE social_webhook_events (
  provider text NOT NULL,
  event_id text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(provider,event_id)
);
