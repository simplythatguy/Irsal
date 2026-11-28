-- Organizer-controlled Stripe connections. No card, bank or OAuth access-token
-- data is retained. Connecting an account does not enable ticket charging.
CREATE TABLE organizer_payment_accounts (
  organization_id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
  account_id text UNIQUE,
  mode text NOT NULL CHECK(mode IN ('test','live')),
  label text NOT NULL DEFAULT '',
  charges_enabled boolean NOT NULL DEFAULT false,
  payouts_enabled boolean NOT NULL DEFAULT false,
  details_submitted boolean NOT NULL DEFAULT false,
  country text NOT NULL DEFAULT '',
  currency text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT 'unconnected' CHECK(state IN ('unconnected','connected','unavailable')),
  checked_at timestamptz,
  FOREIGN KEY(organization_id,owner_id) REFERENCES campaign_groups(id,owner_id) ON DELETE CASCADE
);
CREATE TRIGGER organizer_payment_accounts_owner BEFORE INSERT OR UPDATE ON organizer_payment_accounts FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER organizer_payment_accounts_active BEFORE INSERT OR UPDATE ON organizer_payment_accounts FOR EACH ROW EXECUTE FUNCTION irsal_public_organizer_active();
CREATE TABLE organizer_payment_oauth (
  state_hash text PRIMARY KEY,
  organization_id text NOT NULL,
  owner_id text NOT NULL,
  workos_id text NOT NULL,
  email text NOT NULL,
  nonce_hash text NOT NULL,
  mode text NOT NULL CHECK(mode IN ('test','live')),
  expected_revision integer NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  FOREIGN KEY(organization_id,owner_id) REFERENCES campaign_groups(id,owner_id) ON DELETE CASCADE
);
CREATE INDEX organizer_payment_oauth_expiry ON organizer_payment_oauth(expires_at);
CREATE TRIGGER organizer_payment_oauth_owner BEFORE INSERT OR UPDATE ON organizer_payment_oauth FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER organizer_payment_oauth_active BEFORE INSERT OR UPDATE ON organizer_payment_oauth FOR EACH ROW EXECUTE FUNCTION irsal_public_organizer_active();
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON organizer_payment_accounts,organizer_payment_oauth TO irsal_runtime; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON organizer_payment_accounts,organizer_payment_oauth TO irsal_local_runtime; END IF;
END $$;
