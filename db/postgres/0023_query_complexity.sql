-- Applied atomically by npm run db:init. Never edit an applied migration.
-- Indexed access paths for guest/order search, admission lookup and public
-- discovery. Expression indexes avoid rewriting existing rows, so validation
-- triggers do not run during this migration.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Lower-cased attendee names/emails in admission order. chr(1) separates
-- fields so a search term (control characters removed) never spans two values.
CREATE FUNCTION irsal_admission_search(admissions jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT COALESCE(string_agg(lower(COALESCE(a->>'name','')||chr(1)||COALESCE(a->>'email','')),chr(1) ORDER BY n),'')
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(admissions)='array' THEN admissions ELSE '[]'::jsonb END) WITH ORDINALITY x(a,n)
$$;
CREATE FUNCTION irsal_guest_search(name text, email text, admissions jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(name)||chr(1)||lower(email)||chr(1)||public.irsal_admission_search(admissions)
$$;
CREATE INDEX event_guests_search ON event_guests USING gin (irsal_guest_search(name,email,admissions) gin_trgm_ops);
CREATE INDEX event_guests_admission_search ON event_guests USING gin (irsal_admission_search(admissions) gin_trgm_ops) WHERE order_id IS NOT NULL;
-- Group admission codes resolve through containment instead of a table scan.
CREATE INDEX event_guests_admissions ON event_guests USING gin (admissions jsonb_path_ops);

CREATE INDEX event_orders_search ON event_orders USING gin ((lower(name)||chr(1)||lower(email)||chr(1)||lower(id)) gin_trgm_ops);
CREATE INDEX event_orders_owner_created ON event_orders(owner_id,created_at DESC,id DESC);
CREATE INDEX event_payments_event_finance ON event_payments(owner_id,event_id,mode,created_at DESC,id DESC);

-- Saved schedules are ISO instants with explicit offsets, so parsing does not
-- depend on the session time zone. Invalid legacy text sorts as unscheduled
-- rather than failing a registration write.
CREATE FUNCTION irsal_instant(value text) RETURNS timestamptz
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN value ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$'
    AND pg_input_is_valid(value,'timestamptz') THEN value::timestamptz END
$$;
CREATE FUNCTION irsal_discovery_sort(ticketing jsonb, snapshot jsonb) RETURNS timestamptz
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT COALESCE(public.irsal_instant(ticketing->>'startsAt'),public.irsal_instant(snapshot->>'startsAt'),'infinity'::timestamptz)
$$;
CREATE FUNCTION irsal_discovery_end(ticketing jsonb, snapshot jsonb) RETURNS timestamptz
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT COALESCE(public.irsal_instant(ticketing->>'endsAt'),public.irsal_instant(snapshot->>'endsAt'),'infinity'::timestamptz)
$$;
CREATE FUNCTION irsal_discovery_search(snapshot jsonb, ticketing jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(COALESCE(snapshot->>'title','')||chr(1)||COALESCE(snapshot->>'description','')||chr(1)||COALESCE((ticketing->'tags')::text,''))
$$;
-- Discovery reads only events that have not ended, then orders that bounded
-- set; past listings accumulate and would otherwise dominate every page.
CREATE INDEX event_registration_discovery_live ON event_registrations(irsal_discovery_end(ticketing,snapshot))
  WHERE state<>'draft' AND snapshot IS NOT NULL AND ticketing->>'listing'='public';
CREATE INDEX event_registration_discovery_search ON event_registrations USING gin (irsal_discovery_search(snapshot,ticketing) gin_trgm_ops)
  WHERE state<>'draft' AND snapshot IS NOT NULL AND ticketing->>'listing'='public';
CREATE INDEX event_registration_discovery_venue ON event_registrations USING gin (lower(COALESCE(snapshot->>'venue','')) gin_trgm_ops)
  WHERE state<>'draft' AND snapshot IS NOT NULL AND ticketing->>'listing'='public';
