import type { Campaign, DesignMessage } from './document.ts';
import type { PostgresDatabase } from './postgres.ts';
import { z } from 'zod';
import { ApiError, database } from './server';
import { requestUser } from './request-user';
import { campaignSchema } from './validation.ts';
import { validateOwnedAssets } from './owned-assets';
import {
  EVENT_CONVERSATION_MAX_PAGE_SIZE,
  EVENT_CONVERSATION_PAGE_SIZE,
  type EventConversationPage,
} from './event-conversation.ts';

/** Append within the caller's campaign + revision transaction, after saving.
 * Matching the exact accepted payload prevents rejected/stale saves from leaking
 * speculative turns. An omitted message or undo never removes archived turns.
 */
export function mirrorEventConversation(
  db: PostgresDatabase,
  campaign: Pick<Campaign, 'id' | 'revision'>,
  savedPayload: string,
) {
  return db
    .prepare(`INSERT INTO event_conversation_messages(event_id,owner_id,message_id,message)
      SELECT c.id,c.owner_id,m.value->>'id',m.value FROM campaigns c
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.payload->'messages','[]'::jsonb))
        WITH ORDINALITY m(value,ordinal)
      WHERE c.id=? AND c.owner_id=? AND c.revision=? AND c.payload=?::jsonb
        AND NOT EXISTS(SELECT 1 FROM event_conversation_messages saved
          WHERE saved.event_id=c.id AND saved.message_id=m.value->>'id')
      ORDER BY m.ordinal ON CONFLICT(event_id,message_id) DO NOTHING`)
    .bind(campaign.id, requestUser().id, campaign.revision, savedPayload);
}

function encodeCursor(eventId: string, position: string) {
  return btoa(JSON.stringify([1, eventId, position]))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodeCursor(eventId: string, cursor: string | null) {
  if (cursor === null) return null;
  try {
    if (!/^[A-Za-z0-9_-]{1,400}$/.test(cursor)) throw new Error();
    const value: unknown = JSON.parse(
      atob(cursor.replace(/-/g, '+').replace(/_/g, '/')),
    );
    if (
      !Array.isArray(value) ||
      value.length !== 3 ||
      value[0] !== 1 ||
      value[1] !== eventId ||
      typeof value[2] !== 'string' ||
      !/^[1-9][0-9]{0,18}$/.test(value[2]) ||
      BigInt(value[2]) > BigInt('9223372036854775807')
    )
      throw new Error();
    return value[2] as string;
  } catch {
    throw new ApiError(
      'This conversation cursor is invalid. Reload the conversation.',
      400,
    );
  }
}

const messageSchema = campaignSchema.shape.messages.unwrap().element;
const voiceMessageSchema = messageSchema
  .pick({
    id: true,
    role: true,
    text: true,
    createdAt: true,
    source: true,
    attachments: true,
  })
  .extend({
    source: z.literal('voice'),
    attachments: z
      .array(
        z.object({
          url: z.string().regex(/^\/api\/assets\/[a-f0-9-]{36}$/),
          name: z.string().max(200),
        }).strict(),
      )
      .max(8)
      .optional(),
  })
  .strict()
  .refine(
    (message) => !!message.text.trim() || !!message.attachments?.length,
    'A voice message needs text or an attached image.',
  );
const voiceAppendSchema = z
  .object({ messages: z.array(voiceMessageSchema).min(1).max(8) })
  .strict()
  .refine(
    ({ messages }) =>
      new Set(messages.map((message) => message.id)).size === messages.length,
    'A voice batch cannot repeat a message ID.',
  )
  .refine(
    (input) => JSON.stringify(input).length <= 64000,
    'Keep the voice conversation batch under 64,000 characters.',
  );

/** Foreground conversation does not change the revision of a running native task. */
export async function appendVoiceConversation(
  eventId: string,
  input: unknown,
): Promise<Pick<EventConversationPage, 'eventId' | 'revision' | 'messages'>> {
  z.uuid().parse(eventId);
  const { messages } = voiceAppendSchema.parse(input);
  await validateOwnedAssets(messages);
  const db = database();
  const ownerId = requestUser().id;
  const payload = JSON.stringify(messages);
  // Event writes and native mirrors take this same parent row lock. An archive,
  // deletion or competing append cannot pass between validation and insertion.
  const activeEvent = `SELECT c.id,c.owner_id,c.revision FROM campaigns c
    JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id
    WHERE c.id=? AND c.owner_id=? AND g.archived=0
      AND COALESCE((c.payload->>'archived')::boolean,false)=false`;
  const results = await db.batch([
    db.prepare(activeEvent + ' FOR UPDATE OF c FOR SHARE OF g')
      .bind(eventId, ownerId),
    db.prepare(`WITH active AS (${activeEvent}),
      incoming AS (SELECT value,ordinal FROM jsonb_array_elements(?::jsonb) WITH ORDINALITY m(value,ordinal)),
      conflicts AS (SELECT 1 FROM incoming i JOIN event_conversation_messages saved
        ON saved.event_id=? AND saved.owner_id=? AND saved.message_id=i.value->>'id'
        WHERE saved.message<>i.value)
      INSERT INTO event_conversation_messages(event_id,owner_id,message_id,message)
      SELECT a.id,a.owner_id,i.value->>'id',i.value FROM active a CROSS JOIN incoming i
      WHERE NOT EXISTS(SELECT 1 FROM conflicts)
      ORDER BY i.ordinal ON CONFLICT(event_id,message_id) DO NOTHING`)
      .bind(eventId, ownerId, payload, eventId, ownerId),
    db.prepare(`SELECT saved.position::text,saved.message FROM event_conversation_messages saved
      JOIN jsonb_array_elements(?::jsonb) WITH ORDINALITY i(value,ordinal)
        ON saved.message_id=i.value->>'id' AND saved.message=i.value
      WHERE saved.event_id=? AND saved.owner_id=? ORDER BY i.ordinal`)
      .bind(payload, eventId, ownerId),
  ]);
  const event = z.object({ revision: z.number().int().positive() })
    .optional()
    .parse(results[0].results[0]);
  if (!event) throw new ApiError('Active Event not found.', 404);
  if (results[2].results.length !== messages.length)
    throw new ApiError(
      'A saved voice message has different contents. Retry its original message.',
      409,
    );
  const stored = results[2].results.map((row) => {
    const saved = z.object({
      position: z.string().regex(/^[1-9][0-9]{0,18}$/),
      message: voiceMessageSchema,
    }).parse(row);
    return { ...saved.message, position: saved.position };
  });
  return { eventId, revision: event.revision, messages: stored };
}
type MessageRow = {
  position: string;
  message: unknown;
};
type EventRow = {
  revision: number;
  canvas_ids: string[];
  messages: MessageRow[] | null;
};

export async function readEventConversation(
  eventId: string,
  query: URLSearchParams,
): Promise<EventConversationPage> {
  const before = decodeCursor(eventId, query.get('before'));
  const rawLimit = query.get('limit');
  const limit =
    rawLimit === null ? EVENT_CONVERSATION_PAGE_SIZE : Number(rawLimit);
  if (
    rawLimit !== null &&
    (!/^[1-9][0-9]{0,2}$/.test(rawLimit) ||
      limit > EVENT_CONVERSATION_MAX_PAGE_SIZE)
  )
    throw new ApiError('Choose between 1 and 100 conversation messages.', 400);
  const db = database();
  const ownerId = requestUser().id;
  // This single snapshot both establishes Event ownership and reads the page.
  // A missing message table row must not turn a foreign/deleted Event into [].
  // Match canvasesFor: absent/empty legacy arrays have only the implicit main
  // poster; an explicit nonempty array is authoritative, even without main.
  const result = await db
    .prepare(`SELECT c.revision,
      ARRAY(SELECT canvas->>'id' FROM jsonb_array_elements(COALESCE(NULLIF(c.payload->'canvases','[]'::jsonb),'[{"id":"main"}]'::jsonb)) canvas) AS canvas_ids,
      page.messages
    FROM campaigns c LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('position',m.position::text,'message',m.message) ORDER BY m.position DESC) AS messages
      FROM (SELECT position,message FROM event_conversation_messages
        WHERE event_id=c.id AND owner_id=c.owner_id AND (?::bigint IS NULL OR position < ?::bigint)
        ORDER BY position DESC LIMIT ?) m
    ) page ON true WHERE c.id=? AND c.owner_id=?`)
    .bind(before, before, limit + 1, eventId, ownerId)
    .first<EventRow>();
  if (!result) throw new ApiError('Event not found.', 404);
  const rows = result.messages ?? [];
  const selected = rows.slice(0, limit);
  const canvases = new Set(result.canvas_ids);
  const messages: DesignMessage[] = selected.map((row) =>
    messageSchema.parse(row.message),
  );
  const assetKeys = [
    ...new Set(
      messages.flatMap((message) =>
        (message.attachments ?? []).map((attachment) =>
          attachment.url.slice('/api/assets/'.length),
        ),
      ),
    ),
  ];
  const ready = assetKeys.length
    ? await db
        .prepare(
          "SELECT key FROM stored_assets WHERE owner_id=? AND state='ready' AND key=ANY(?::text[])",
        )
        .bind(ownerId, assetKeys)
        .all<{ key: string }>()
    : { results: [] };
  const ownedAssets = new Set(
    ready.results.map((asset) => '/api/assets/' + asset.key),
  );
  return {
    eventId,
    revision: result.revision,
    messages: messages
      .map((message, index) => ({
        ...message,
        position: selected[index].position!,
        ...(message.canvasIds
          ? { canvasIds: message.canvasIds.filter((id) => canvases.has(id)) }
          : {}),
        ...(message.attachments
          ? {
              attachments: message.attachments.filter((asset) =>
                ownedAssets.has(asset.url),
              ),
            }
          : {}),
      }))
      .reverse(),
    nextCursor:
      rows.length > limit
        ? encodeCursor(eventId, selected.at(-1)!.position!)
        : null,
  };
}
