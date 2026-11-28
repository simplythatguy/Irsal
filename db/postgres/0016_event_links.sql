-- Stable UUID slugs remain the event/collection identity. Custom paths are
-- aliases; old invitations and private receipts keep resolving to the event.
ALTER TABLE event_registrations ADD COLUMN public_slug text;
CREATE TABLE event_link_aliases (
  slug text PRIMARY KEY CHECK(length(slug) BETWEEN 3 AND 64 AND slug ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$' AND slug !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'),
  event_id text NOT NULL,
  owner_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(event_id,owner_id) REFERENCES event_registrations(event_id,owner_id) ON DELETE CASCADE
);
CREATE INDEX event_link_aliases_event ON event_link_aliases(event_id);
CREATE TRIGGER event_link_aliases_owner BEFORE INSERT OR UPDATE ON event_link_aliases FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE TRIGGER event_link_aliases_active BEFORE INSERT OR UPDATE ON event_link_aliases FOR EACH ROW EXECUTE FUNCTION irsal_require_active_event();
CREATE FUNCTION irsal_set_event_link(event_key text,owner_key text,expected_revision integer,new_slug text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE registration event_registrations%ROWTYPE; claimed event_link_aliases%ROWTYPE;
BEGIN
  SELECT * INTO registration FROM event_registrations WHERE event_id=event_key AND owner_id=owner_key FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Set up the event page before changing its link.' USING ERRCODE='P0001'; END IF;
  IF COALESCE(registration.public_slug,'')=COALESCE(new_slug,'') THEN RETURN; END IF;
  IF registration.revision<>expected_revision THEN RAISE EXCEPTION 'This event page changed. Refresh before changing its link.' USING ERRCODE='P0001'; END IF;
  IF new_slug IS NOT NULL AND new_slug<>'' THEN
    SELECT * INTO claimed FROM event_link_aliases WHERE slug=new_slug;
    IF FOUND AND claimed.event_id<>event_key THEN RAISE EXCEPTION 'This event link is already in use.' USING ERRCODE='23505'; END IF;
    IF NOT FOUND AND (SELECT count(*) FROM event_link_aliases WHERE event_id=event_key)>=20 THEN RAISE EXCEPTION 'This event has reached its custom-link limit. Reuse an earlier link or the original event link.' USING ERRCODE='P0001'; END IF;
    INSERT INTO event_link_aliases(slug,event_id,owner_id) VALUES(new_slug,event_key,owner_key) ON CONFLICT(slug) DO NOTHING;
    IF NOT EXISTS(SELECT 1 FROM event_link_aliases WHERE slug=new_slug AND event_id=event_key AND owner_id=owner_key) THEN RAISE EXCEPTION 'This event link is already in use.' USING ERRCODE='23505'; END IF;
  END IF;
  UPDATE event_registrations SET public_slug=NULLIF(new_slug,''),revision=revision+1,updated_at=now() WHERE event_id=event_key AND owner_id=owner_key;
END $$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON event_link_aliases TO irsal_runtime; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN GRANT SELECT,INSERT,UPDATE,DELETE ON event_link_aliases TO irsal_local_runtime; END IF;
END $$;
