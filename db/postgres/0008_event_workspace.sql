-- Event/Organization are presentation names. Existing campaign IDs, payloads,
-- saved revisions and generation receipts remain intact.
CREATE TABLE event_teams (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  organization_id text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 150),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at text NOT NULL,
  UNIQUE (id, organization_id, owner_id),
  FOREIGN KEY (organization_id, owner_id) REFERENCES campaign_groups(id, owner_id) ON DELETE CASCADE
);
CREATE INDEX event_teams_owner_organization ON event_teams(owner_id, organization_id, name, id);
CREATE TRIGGER event_teams_enabled_owner BEFORE INSERT OR UPDATE ON event_teams
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

-- Small stored columns support index reads without fetching full conversations.
-- Settlement itself is calculated at read time, never by a timer/history rewrite.
ALTER TABLE campaigns ADD COLUMN team_id text GENERATED ALWAYS AS (payload->>'teamId') STORED;
ALTER TABLE campaigns ADD COLUMN lifecycle jsonb GENERATED ALWAYS AS (payload->'lifecycle') STORED;
ALTER TABLE campaigns ADD CONSTRAINT campaign_team_organization CHECK (team_id IS NULL OR group_id IS NOT NULL);
ALTER TABLE campaigns ADD CONSTRAINT campaign_team_owner FOREIGN KEY (team_id, group_id, owner_id)
  REFERENCES event_teams(id, organization_id, owner_id);
CREATE INDEX campaigns_owner_team ON campaigns(owner_id, team_id) WHERE team_id IS NOT NULL;

CREATE TABLE organization_defaults (
  organization_id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  connected_account_ids jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(connected_account_ids)='array'),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at text NOT NULL,
  FOREIGN KEY (organization_id, owner_id) REFERENCES campaign_groups(id, owner_id) ON DELETE CASCADE
);
CREATE INDEX organization_defaults_owner ON organization_defaults(owner_id, organization_id);
CREATE TRIGGER organization_defaults_enabled_owner BEFORE INSERT OR UPDATE ON organization_defaults
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

CREATE TABLE saved_pins (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  organization_id text NOT NULL,
  team_id text,
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 150),
  address jsonb NOT NULL CHECK (jsonb_typeof(address)='object'),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  updated_at text NOT NULL,
  FOREIGN KEY (organization_id, owner_id) REFERENCES campaign_groups(id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (team_id, organization_id, owner_id) REFERENCES event_teams(id, organization_id, owner_id),
  CONSTRAINT saved_pin_address CHECK (
    address ?& ARRAY['label','lat','lng']
    AND jsonb_typeof(address->'label')='string'
    AND length(btrim(address->>'label')) BETWEEN 1 AND 500
    AND jsonb_typeof(address->'lat')='number'
    AND jsonb_typeof(address->'lng')='number'
    AND (address->>'lat')::double precision BETWEEN -90 AND 90
    AND (address->>'lng')::double precision BETWEEN -180 AND 180
  ),
  CONSTRAINT saved_pin_distance CHECK (
    2 * 6371008.8 * asin(sqrt(least(1.0, greatest(0.0,
      power(sin(radians(lat - (address->>'lat')::double precision) / 2), 2)
      + cos(radians(lat)) * cos(radians((address->>'lat')::double precision))
      * power(sin(radians(lng - (address->>'lng')::double precision) / 2), 2)
    )))) <= 5000
  )
);
CREATE INDEX saved_pins_owner_organization_team ON saved_pins(owner_id, organization_id, team_id, updated_at DESC, id);
CREATE TRIGGER saved_pins_enabled_owner BEFORE INSERT OR UPDATE ON saved_pins
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
