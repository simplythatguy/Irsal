-- Exact provider resources observed through an owned profile. This mapping is
-- required before an ID supplied by a browser can be read or changed.
CREATE TABLE social_resources (
  kind text NOT NULL,
  provider_id text NOT NULL,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  profile_id text NOT NULL,
  account_id text,
  observed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(kind,provider_id)
);
CREATE INDEX social_resources_owner ON social_resources(owner_id,profile_id,kind);
CREATE TRIGGER social_resources_enabled_owner BEFORE INSERT OR UPDATE ON social_resources
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
