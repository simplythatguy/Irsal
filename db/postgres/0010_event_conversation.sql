-- The campaign payload remains a bounded model/editor context. The conversation
-- is an immutable, independently paginated record of successfully saved turns.
CREATE UNIQUE INDEX campaigns_event_conversation_owner ON campaigns (id, owner_id);
CREATE TABLE event_conversation_messages (
  position bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id text NOT NULL,
  owner_id text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  message_id text NOT NULL CHECK (length(message_id) BETWEEN 1 AND 80),
  message jsonb NOT NULL CHECK (
    jsonb_typeof(message) = 'object'
    AND message->>'id' = message_id
    AND message->>'role' IN ('user', 'assistant')
    AND jsonb_typeof(message->'text') = 'string'
    AND length(message->>'text') <= 10000
  ),
  FOREIGN KEY (event_id, owner_id) REFERENCES campaigns(id, owner_id) ON DELETE CASCADE,
  UNIQUE (event_id, message_id)
);
CREATE INDEX event_conversation_owner_page ON event_conversation_messages (owner_id, event_id, position DESC);
CREATE TRIGGER event_conversation_enabled_owner BEFORE INSERT ON event_conversation_messages
FOR EACH ROW EXECUTE FUNCTION irsal_require_enabled_owner();

-- Stream retained revisions in order, processing at most the existing 100-turn
-- payload per statement. This recovers messages dropped by the rolling context
-- without collecting every large revision into a single JSON aggregate. Earliest
-- saved contents win when an old message ID appears in multiple revisions.
-- Disabled accounts are left to their durable deletion job.
DO $$
DECLARE
  event_row record;
  revision_row record;
BEGIN
  FOR event_row IN
    SELECT c.id, c.owner_id, c.payload FROM campaigns c
    JOIN studio_users u ON u.id=c.owner_id AND u.enabled=1
    ORDER BY c.id
  LOOP
    FOR revision_row IN
      SELECT payload FROM revisions WHERE campaign_id=event_row.id ORDER BY revision
    LOOP
      INSERT INTO event_conversation_messages(event_id, owner_id, message_id, message)
      SELECT event_row.id, event_row.owner_id, m.value->>'id', m.value
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(revision_row.payload->'messages')='array'
        THEN revision_row.payload->'messages' ELSE '[]'::jsonb END) WITH ORDINALITY m(value, ordinal)
      WHERE m.ordinal <= 100 AND jsonb_typeof(m.value)='object'
        AND length(m.value->>'id') BETWEEN 1 AND 80
        AND m.value->>'role' IN ('user', 'assistant')
        AND jsonb_typeof(m.value->'text')='string' AND length(m.value->>'text') <= 10000
        AND NOT EXISTS(SELECT 1 FROM event_conversation_messages saved
          WHERE saved.event_id=event_row.id AND saved.message_id=m.value->>'id')
      ORDER BY m.ordinal
      ON CONFLICT (event_id, message_id) DO NOTHING;
    END LOOP;
    INSERT INTO event_conversation_messages(event_id, owner_id, message_id, message)
    SELECT event_row.id, event_row.owner_id, m.value->>'id', m.value
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event_row.payload->'messages')='array'
      THEN event_row.payload->'messages' ELSE '[]'::jsonb END) WITH ORDINALITY m(value, ordinal)
    WHERE m.ordinal <= 100 AND jsonb_typeof(m.value)='object'
      AND length(m.value->>'id') BETWEEN 1 AND 80
      AND m.value->>'role' IN ('user', 'assistant')
      AND jsonb_typeof(m.value->'text')='string' AND length(m.value->>'text') <= 10000
      AND NOT EXISTS(SELECT 1 FROM event_conversation_messages saved
        WHERE saved.event_id=event_row.id AND saved.message_id=m.value->>'id')
    ORDER BY m.ordinal
    ON CONFLICT (event_id, message_id) DO NOTHING;
  END LOOP;
END $$;

-- Runtime roles are provisioned independently of migrations. Do not depend on
-- database-specific default grants: even broad defaults must leave this table
-- append-only. Parent Event/account FK cascades run without a runtime DELETE
-- grant on the child table. Migration/admin ownership remains separate.
REVOKE ALL ON TABLE public.event_conversation_messages FROM PUBLIC;
REVOKE ALL ON SEQUENCE public.event_conversation_messages_position_seq FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_runtime') THEN
    REVOKE ALL ON TABLE public.event_conversation_messages FROM irsal_runtime;
    REVOKE ALL ON SEQUENCE public.event_conversation_messages_position_seq FROM irsal_runtime;
    GRANT SELECT,INSERT ON TABLE public.event_conversation_messages TO irsal_runtime;
    GRANT USAGE ON SEQUENCE public.event_conversation_messages_position_seq TO irsal_runtime;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='irsal_local_runtime') THEN
    REVOKE ALL ON TABLE public.event_conversation_messages FROM irsal_local_runtime;
    REVOKE ALL ON SEQUENCE public.event_conversation_messages_position_seq FROM irsal_local_runtime;
    GRANT SELECT,INSERT ON TABLE public.event_conversation_messages TO irsal_local_runtime;
    GRANT USAGE ON SEQUENCE public.event_conversation_messages_position_seq TO irsal_local_runtime;
  END IF;
END
$$;
