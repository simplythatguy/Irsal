import { api } from './client.ts';
import { z } from 'zod';
import type { DesignMessage } from './document.ts';
import type { ReadCache } from './read-cache.ts';
import {
  EVENT_CONVERSATION_PAGE_SIZE,
  type EventConversationPage,
} from './event-conversation.ts';

export const eventConversationPrefix = (eventId: string) =>
  'event-conversation:' + encodeURIComponent(eventId) + ':';
export const eventConversationKey = (
  eventId: string,
  revision = 0,
  before: string | null = null,
) => eventConversationPrefix(eventId) + revision + ':' + (before ?? 'latest');
export const canReadEventConversation = (eventId: string) =>
  !!eventId && eventId !== 'draft' && eventId !== 'example';

export async function readEventConversationPage(
  cache: ReadCache,
  eventId: string,
  revision = 0,
  before: string | null = null,
  refresh = false,
  signal?: AbortSignal,
): Promise<EventConversationPage> {
  const key = eventConversationKey(eventId, revision, before);
  const query = new URLSearchParams({
    limit: String(EVENT_CONVERSATION_PAGE_SIZE),
  });
  if (before) query.set('before', before);
  const fetchPage = async (sharedSignal: AbortSignal) => {
    const result = await api<EventConversationPage>(
      '/api/designs/' + encodeURIComponent(eventId) + '/messages?' + query,
      { signal: sharedSignal },
    );
    if (
      result.eventId !== eventId ||
      !Number.isInteger(result.revision) ||
      result.revision < revision ||
      !Array.isArray(result.messages) ||
      result.messages.some(
        (message) =>
          typeof message.position !== 'string' ||
          !/^[1-9][0-9]{0,18}$/.test(message.position),
      ) ||
      (result.nextCursor !== null && typeof result.nextCursor !== 'string')
    )
      throw new Error(
        'This conversation changed. Try loading its history again.',
      );
    return result;
  };
  return cache.read(key, fetchPage, refresh, signal);
}

/** GET-only intent read owned by the existing authenticated Studio cache. */
export function prefetchEventConversation(
  cache: ReadCache,
  eventId: string,
  revision = 0,
) {
  if (!canReadEventConversation(eventId)) return;
  void readEventConversationPage(cache, eventId, revision).catch(() => {});
}

export function invalidateEventConversation(cache: ReadCache, eventId: string) {
  cache.invalidatePrefix(eventConversationPrefix(eventId));
}

export type VoiceConversationMessage = Pick<
  DesignMessage,
  'id' | 'role' | 'text' | 'createdAt' | 'attachments'
> & { source: 'voice' };

const voiceAppendResultSchema = z.object({
  eventId: z.uuid(),
  revision: z.number().int().positive(),
  messages: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        role: z.enum(['user', 'assistant']),
        text: z.string().max(10000),
        source: z.literal('voice'),
        createdAt: z.iso.datetime({ offset: true }).optional(),
        attachments: z
          .array(
            z.object({
              url: z.string().regex(/^\/api\/assets\/[a-f0-9-]{36}$/),
              name: z.string().max(200),
            }).strict(),
          )
          .max(8)
          .optional(),
        position: z.string().regex(/^[1-9][0-9]{0,18}$/),
      }).strict(),
    )
    .min(1)
    .max(8),
}).strict();

/** Persist exact foreground turns without invalidating native revision guards. */
export async function appendVoiceConversation(
  cache: ReadCache,
  eventId: string,
  messages: VoiceConversationMessage[],
  signal?: AbortSignal,
): Promise<Pick<EventConversationPage, 'eventId' | 'revision' | 'messages'>> {
  const body: unknown = await api(
    '/api/designs/' + encodeURIComponent(eventId) + '/messages',
    { method: 'POST', body: JSON.stringify({ messages }), signal },
  );
  const result = voiceAppendResultSchema.parse(body);
  if (
    result.eventId !== eventId ||
    result.messages.length !== messages.length ||
    result.messages.some((message, index) => message.id !== messages[index]?.id)
  )
    throw new Error('The saved voice conversation belongs to a different turn.');
  invalidateEventConversation(cache, eventId);
  return result;
}
