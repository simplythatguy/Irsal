-- Existing deployments grant access table by table, so a newly created jobs
-- table needs the same bounded runtime privileges as designs and revisions.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'irsal_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE
      ON TABLE public.generation_jobs TO irsal_runtime;
  END IF;
END
$$;
