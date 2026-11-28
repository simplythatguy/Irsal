import type { ReadCache } from './read-cache.ts';
import type { MessageAudience } from './event-messages.ts';

/** Session key of Message's draft; the screen and the event page share it. */
export const messageDraftKey = (eventId: string) => 'event-message-editor:' + eventId;

type HeldDraft = { text: string; step: { kind: string } };

/**
 * Starts Message with this audience and text unless the host is already writing or
 * reviewing one. Nothing is sent; Message still runs its native review.
 */
export function prefillMessage(cache: ReadCache, eventId: string, audience: MessageAudience, text: string) {
  const held = cache.peekState<HeldDraft>(messageDraftKey(eventId));
  if (held && held.step.kind !== 'sent' && (held.step.kind !== 'compose' || held.text.trim())) return;
  cache.rememberState(messageDraftKey(eventId), {
    audience,
    text,
    requestId: crypto.randomUUID(),
    step: { kind: 'compose' },
    latest: null,
  });
}
