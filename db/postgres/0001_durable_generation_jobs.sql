ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_id_owner_unique UNIQUE (id, owner_id);

CREATE TABLE generation_jobs (
  id text PRIMARY KEY,
  request_id text NOT NULL,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  design_id text NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  origin text NOT NULL,
  request_payload jsonb NOT NULL CHECK (jsonb_typeof(request_payload)='object'),
  source_payload jsonb NOT NULL CHECK (jsonb_typeof(source_payload)='object'),
  result_payload jsonb CHECK (result_payload IS NULL OR jsonb_typeof(result_payload)='object'),
  progress text NOT NULL DEFAULT 'Waiting to start…',
  http_status integer CHECK (http_status IS NULL OR http_status BETWEEN 200 AND 599),
  failed_stage text,
  timings jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(timings)='object'),
  attempts integer NOT NULL DEFAULT 0,
  lease_token text,
  lease_until timestamptz,
  enqueued_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, request_id),
  FOREIGN KEY (design_id, owner_id)
    REFERENCES campaigns(id, owner_id) ON DELETE RESTRICT
);

CREATE INDEX generation_jobs_owner_open
  ON generation_jobs (owner_id, created_at)
  WHERE consumed_at IS NULL;
CREATE INDEX generation_jobs_dispatch
  ON generation_jobs (enqueued_at, created_at)
  WHERE status='queued';

CREATE TRIGGER generation_jobs_enabled_owner
BEFORE INSERT ON generation_jobs
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();
