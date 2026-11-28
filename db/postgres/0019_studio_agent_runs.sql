CREATE TABLE studio_agent_run_entries (
  position bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id text NOT NULL,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  run_id text NOT NULL CHECK (length(run_id) BETWEEN 1 AND 100),
  entry_id text NOT NULL CHECK (length(entry_id) BETWEEN 1 AND 160),
  entry jsonb NOT NULL CHECK (
    jsonb_typeof(entry)='object'
    AND entry->>'eventId'=event_id
    AND entry->>'runId'=run_id
    AND entry->>'id'=entry_id
    AND octet_length(entry::text)<=64000
  ),
  FOREIGN KEY (event_id,owner_id) REFERENCES campaigns(id,owner_id) ON DELETE CASCADE,
  UNIQUE(event_id,entry_id)
);
CREATE INDEX studio_agent_run_entries_owner_page ON studio_agent_run_entries(owner_id,event_id,position DESC);
CREATE INDEX studio_agent_run_entries_run ON studio_agent_run_entries(owner_id,event_id,run_id,position);
CREATE TRIGGER studio_agent_run_entries_enabled_owner BEFORE INSERT ON studio_agent_run_entries
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
REVOKE ALL ON TABLE public.studio_agent_run_entries FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.studio_agent_run_entries_position_seq FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    REVOKE ALL ON TABLE public.studio_agent_run_entries FROM irsal_runtime;
    REVOKE ALL ON SEQUENCE public.studio_agent_run_entries_position_seq FROM irsal_runtime;
    GRANT SELECT,INSERT ON TABLE public.studio_agent_run_entries TO irsal_runtime;
    GRANT USAGE ON SEQUENCE public.studio_agent_run_entries_position_seq TO irsal_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN
    REVOKE ALL ON TABLE public.studio_agent_run_entries FROM irsal_local_runtime;
    REVOKE ALL ON SEQUENCE public.studio_agent_run_entries_position_seq FROM irsal_local_runtime;
    GRANT SELECT,INSERT ON TABLE public.studio_agent_run_entries TO irsal_local_runtime;
    GRANT USAGE ON SEQUENCE public.studio_agent_run_entries_position_seq TO irsal_local_runtime;
  END IF;
END $$;
