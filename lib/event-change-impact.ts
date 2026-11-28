import type { Campaign } from './document';
import type { EventDetailsEdit } from './event-management';

export function eventChangeImpact(
  before: Pick<Campaign, 'event' | 'lifecycle' | 'eventLocation'>,
  after: Pick<EventDetailsEdit, 'event' | 'lifecycle' | 'eventLocation'>,
) {
  const changes: { field: string; before: string; after: string }[] = [];
  for (const [key, label] of [
    ['title', 'Title'],
    ['organizer', 'Organizer'],
    ['date', 'Date wording'],
    ['time', 'Time wording'],
    ['venue', 'Venue'],
    ['website', 'Website'],
    ['description', 'Description'],
  ] as const) {
    if (before.event[key] !== after.event[key])
      changes.push({
        field: label,
        before: before.event[key] || 'Not set',
        after: after.event[key] || 'Not set',
      });
  }
  for (const [key, label] of [
    ['startsAt', 'Start'],
    ['endsAt', 'End'],
    ['timeZone', 'Time zone'],
  ] as const) {
    const previous = before.lifecycle?.[key] ?? null;
    const next = after.lifecycle?.[key] ?? null;
    const same = key === 'timeZone' || !previous || !next
      ? previous === next
      : Date.parse(previous) === Date.parse(next);
    if (!same)
      changes.push({ field: label, before: previous ?? 'Not set', after: next ?? 'Not set' });
  }
  const point = (value: Campaign['eventLocation']) => value
    ? `${value.address.label} · ${value.lat}, ${value.lng}`
    : 'Not set';
  if (point(before.eventLocation) !== point(after.eventLocation))
    changes.push({ field: 'Precise location', before: point(before.eventLocation), after: point(after.eventLocation) });
  return changes;
}
