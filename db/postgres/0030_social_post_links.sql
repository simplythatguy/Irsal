-- Applied atomically by npm run db:init. Never edit an applied migration.
-- One opaque link token per accepted social delivery that carries the event
-- link. Public pages only ever see the token; the delivery stays private.
CREATE TABLE social_post_links (
  token text PRIMARY KEY CHECK (token ~ '^[A-Za-z0-9]{16}$'),
  delivery_id text NOT NULL UNIQUE,
  owner_id text NOT NULL,
  event_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (delivery_id, owner_id) REFERENCES social_deliveries(id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (event_id, owner_id) REFERENCES campaigns(id, owner_id) ON DELETE CASCADE
);
CREATE INDEX social_post_links_event ON social_post_links(event_id, owner_id);
CREATE TRIGGER social_post_links_enabled_owner BEFORE INSERT ON social_post_links
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
CREATE FUNCTION irsal_social_post_link_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A post link cannot change once its receipt exists.' USING ERRCODE='23514';
END $$;
CREATE TRIGGER social_post_links_immutable BEFORE UPDATE ON social_post_links
FOR EACH ROW EXECUTE FUNCTION irsal_social_post_link_immutable();

-- The token is resolved against the same event when a guest registers and is
-- stored as plain text, without a foreign key: removing a receipt must never
-- rewrite guest or order rows. A token that no longer resolves counts nowhere.
ALTER TABLE event_guests ADD COLUMN post_link text CHECK (post_link ~ '^[A-Za-z0-9]{16}$');
ALTER TABLE event_orders ADD COLUMN post_link text CHECK (post_link ~ '^[A-Za-z0-9]{16}$');
CREATE INDEX event_guests_post_link ON event_guests(post_link) WHERE post_link IS NOT NULL;
CREATE INDEX event_orders_post_link ON event_orders(post_link) WHERE post_link IS NOT NULL;

DO $$ DECLARE role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['irsal_runtime','irsal_local_runtime'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('GRANT SELECT,INSERT ON social_post_links TO %I',role_name);
  END IF;
 END LOOP;
END $$;
