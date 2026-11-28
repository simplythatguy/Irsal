-- Public profiles are explicit reviewed snapshots, never private brand briefs.
CREATE TABLE organizer_profiles (
  organization_id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, owner_id) REFERENCES campaign_groups(id, owner_id) ON DELETE CASCADE
);
CREATE INDEX organizer_profiles_owner ON organizer_profiles(owner_id, organization_id);
CREATE TRIGGER organizer_profiles_enabled_owner BEFORE INSERT OR UPDATE ON organizer_profiles FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE FUNCTION irsal_public_organizer_active() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM campaign_groups WHERE id=NEW.organization_id AND owner_id=NEW.owner_id AND archived=0 FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organization is unavailable or archived' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER organizer_profiles_active BEFORE INSERT OR UPDATE ON organizer_profiles FOR EACH ROW EXECUTE FUNCTION irsal_public_organizer_active();
CREATE INDEX event_registration_discovery ON event_registrations((ticketing->>'category'),updated_at,slug) WHERE state<>'draft' AND ticketing->>'listing'='public';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON organizer_profiles TO irsal_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON organizer_profiles TO irsal_local_runtime;
  END IF;
END $$;
