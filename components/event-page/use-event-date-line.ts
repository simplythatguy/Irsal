import { useSyncExternalStore } from 'react';
import { eventDateLine } from '@/lib/event-page-state';
import type { PublicEvent } from '@/lib/event-operations';

const subscribe = () => () => {};

/**
 * The event's date line in its own zone. Two runtimes can carry different rules for one zone
 * (Workers and a browser read the same instant an hour apart), so while React renders on the
 * server or hydrates, this is the server's own `serverLine`. Afterwards it is the browser's
 * reading, naming the zone when the viewer's clock differs.
 */
export function useEventDateLine(event: PublicEvent | null, serverLine?: string) {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  if (!event) return '';
  if (!hydrated) return serverLine ?? eventDateLine(event, event);
  return eventDateLine(event, event, { zone: 'auto' });
}
