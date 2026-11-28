-- The event poster: the poster chosen with Use this until a newer poster is made, otherwise the
-- newest completed poster. Posters made to be chosen between never take its place unchosen.
CREATE OR REPLACE FUNCTION irsal_design_summary(p jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  WITH saved_canvases AS (
    SELECT c.value, c.ordinal
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'canvases')='array'
      THEN p->'canvases' ELSE '[]'::jsonb END) WITH ORDINALITY c(value,ordinal)
  ), documents AS (
    SELECT c.ordinal, c.value->>'id' AS id,
      CASE WHEN c.value->>'id'=COALESCE(p->>'activeCanvasId',p#>>'{canvases,0,id}')
        THEN p->'document' ELSE c.value->'document' END AS document,
      CASE WHEN c.value->>'id'=COALESCE(p->>'activeCanvasId',p#>>'{canvases,0,id}')
        THEN p->'generation' ELSE c.value->'generation' END AS generation,
      CASE WHEN c.value->>'id'=COALESCE(p->>'activeCanvasId',p#>>'{canvases,0,id}')
        THEN COALESCE(p->>'canvasFormat',c.value->>'format','portrait')
        ELSE COALESCE(c.value->>'format','portrait') END AS format
    FROM saved_canvases c
    UNION ALL
    SELECT 0,NULL,p->'document',p->'generation',COALESCE(p->>'canvasFormat','portrait')
    WHERE NOT EXISTS(SELECT 1 FROM saved_canvases)
  ), posters AS (
    SELECT * FROM documents
    WHERE jsonb_array_length(CASE WHEN jsonb_typeof(document->'layers')='array'
      THEN document->'layers' ELSE '[]'::jsonb END)>0
  ), candidates AS (
    SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(p#>'{posterChoice,canvasIds}')='array'
      THEN p#>'{posterChoice,canvasIds}' ELSE '[]'::jsonb END) AS id
    UNION
    SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(m.value->'canvasIds')='array'
      THEN m.value->'canvasIds' ELSE '[]'::jsonb END)
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'messages')='array'
      THEN p->'messages' ELSE '[]'::jsonb END) m(value)
    WHERE m.value->>'posterChoice'='true'
  ), latest AS (
    SELECT document,format,generation FROM posters
    WHERE id IS NULL OR id NOT IN (SELECT id FROM candidates)
    ORDER BY generation->>'completedAt' DESC NULLS LAST,ordinal DESC LIMIT 1
  ), chosen AS (
    SELECT document,format FROM posters WHERE id=p#>>'{poster,canvasId}'
      AND NOT EXISTS (SELECT 1 FROM latest
        WHERE COALESCE(latest.generation->>'completedAt','')>COALESCE(p#>>'{poster,chosenAt}',''))
    LIMIT 1
  ), latest_poster AS (
    SELECT document,format FROM (
      SELECT document,format,0 AS rank FROM chosen
      UNION ALL SELECT document,format,1 FROM latest
      UNION ALL SELECT * FROM (SELECT document,format,2 FROM posters
        ORDER BY generation->>'completedAt' DESC NULLS LAST,ordinal DESC LIMIT 1) newest
    ) ranked ORDER BY rank LIMIT 1
  ), poster_image AS (
    SELECT l.value->>'src' AS source
    FROM latest_poster CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(document->'overrides'->format)='array'
        THEN document->'overrides'->format
        ELSE document->'layers' END) WITH ORDINALITY l(value,ordinal)
    WHERE l.value->>'type'='image' AND jsonb_typeof(l.value->'src')='string'
      AND NULLIF(btrim(l.value->>'src'),'') IS NOT NULL
    ORDER BY l.ordinal LIMIT 1
  )
  SELECT jsonb_build_object(
    'pinned', COALESCE((p->>'pinned')::boolean, false)::integer,
    'archived', COALESCE((p->>'archived')::boolean, false)::integer,
    'settled', COALESCE((p->>'settled')::boolean, false)::integer,
    'draft', (COALESCE(jsonb_array_length(p#>'{document,layers}'),0)=0 AND
      NOT EXISTS (SELECT 1 FROM saved_canvases c
        WHERE COALESCE(jsonb_array_length(c.value#>'{document,layers}'),0)>0))::integer,
    'preview', left(COALESCE(NULLIF(p->>'composerDraft',''),NULLIF(p->>'brief',''),'Ready to edit'),300),
    'thumbnail', COALESCE((SELECT source FROM poster_image),
      NULLIF((SELECT document#>>'{artDirection,artworkUrl}' FROM latest_poster),'')),
    'background', COALESCE((SELECT document->>'background' FROM latest_poster),
      p#>>'{document,background}')
  )
$$;

-- Replacing an immutable function does not recompute generated stored columns.
-- Refresh only the derived summary, including records awaiting account cleanup.
-- This block holds the table lock until both the refresh and guard restoration
-- finish. The payment guard stays enabled and accepts unchanged payloads.
DO $$
BEGIN
  LOCK TABLE campaigns IN ACCESS EXCLUSIVE MODE;
  ALTER TABLE campaigns DISABLE TRIGGER campaigns_enabled_owner;
  UPDATE campaigns SET payload=payload;
  ALTER TABLE campaigns ENABLE TRIGGER campaigns_enabled_owner;
END $$;
