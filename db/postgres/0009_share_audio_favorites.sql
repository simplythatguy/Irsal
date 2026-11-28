-- Private catalog IDs only. Expiring preview URLs are resolved through the owned account.
CREATE TABLE social_audio_favorites (
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform = 'tiktok'),
  sound_id text NOT NULL CHECK (sound_id ~ '^[0-9]{1,40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, platform, sound_id)
);
CREATE TRIGGER social_audio_favorites_enabled_owner BEFORE INSERT OR UPDATE ON social_audio_favorites
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.social_audio_favorites TO irsal_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.social_audio_favorites TO irsal_local_runtime;
  END IF;
END
$$;
