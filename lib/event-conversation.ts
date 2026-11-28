import type { DesignMessage } from './document.ts';
import type { StudioAgentRun } from './studio-agent-runs.ts';

export function studioAgentReplyId(userMessageId: string) {
  return `${userMessageId.slice(0, 60)}-reply`;
}

/** Move only an exactly owned result whose task and request are visible. */
export function voiceTaskResults(
  eventId: string,
  messages: readonly DesignMessage[],
  runs: readonly StudioAgentRun[],
): Map<string, DesignMessage> {
  const byId = new Map(messages.map((message) => [message.id, message]));
  const results = new Map<string, DesignMessage>();
  for (const run of runs) {
    if (run.eventId !== eventId || run.source !== 'voice') continue;
    const user = byId.get(run.userMessageId);
    const reply = byId.get(studioAgentReplyId(run.userMessageId));
    if (
      user?.role === 'user' &&
      user.source === 'voice' &&
      reply?.role === 'assistant' &&
      reply.source === 'voice'
    )
      results.set(run.id, reply);
  }
  return results;
}

export const EVENT_CONVERSATION_PAGE_SIZE = 50;
export const EVENT_CONVERSATION_MAX_PAGE_SIZE = 100;
export type StoredEventMessage = DesignMessage & { position: string };

export type EventConversationPage = {
  eventId: string;
  revision: number;
  /** Chronological order, oldest first. The initial page contains newest turns. */
  messages: StoredEventMessage[];
  nextCursor: string | null;
};

/** Immutable database order also handles clock skew and turns without dates. */
export function mergeStoredEventMessages(
  existing: readonly StoredEventMessage[],
  incoming: readonly StoredEventMessage[],
): StoredEventMessage[] {
  return [
    ...new Map(
      [...existing, ...incoming].map((message) => [message.id, message]),
    ).values(),
  ].sort((left, right) =>
    BigInt(left.position) < BigInt(right.position)
      ? -1
      : BigInt(left.position) > BigInt(right.position)
        ? 1
        : 0,
  );
}

/** Server history wins for persisted IDs; fresh local turns remain at the end.
 * Never feed the expanded history back into the bounded campaign/model context.
 */
export function mergeEventConversation(
  history: readonly DesignMessage[],
  local: readonly DesignMessage[],
): DesignMessage[] {
  const persisted = new Map(history.map((message) => [message.id, message]));
  const additions = new Map<string | null, DesignMessage[]>();
  const unique = [
    ...new Map(local.map((message) => [message.id, message])).values(),
  ];
  let next: string | null = null;
  // The bounded local transcript can begin BEFORE the newest history page.
  // Anchor local-only turns to their next shared ID instead of appending them
  // after the latest assistant reply. Timestamps are optional on legacy turns.
  for (const message of unique.toReversed()) {
    if (persisted.has(message.id)) next = message.id;
    else additions.set(next, [message, ...(additions.get(next) ?? [])]);
  }
  return [...persisted.values()]
    .flatMap((message) => [...(additions.get(message.id) ?? []), message])
    .concat(additions.get(null) ?? []);
}
