import type { ReadCache } from './read-cache';

export function eventCopySourceIssue(cache: ReadCache, eventId: string) {
  for (const [kind, label] of [
    ['plan', 'Plan'],
    ['ticketing', 'ticket settings'],
  ] as const) {
    if (cache.peekState(`event-${kind}-operation:${eventId}`))
      return `Wait for this event’s ${label} save to finish before copying.`;
    if (cache.peekState(`event-${kind}-draft:${eventId}`))
      return `Save or discard this event’s unfinished ${label} changes before copying.`;
  }
  return null;
}

export function assertEventCopySourceReady(cache: ReadCache, eventId: string) {
  const issue = eventCopySourceIssue(cache, eventId);
  if (issue) throw Error(issue);
}
