import type { Campaign } from './document';
import type { EventPageSnapshot } from './event-operations';
import { eventClockInstant } from './event-dates.ts';
import type { TicketingSettings } from './event-ticketing';
import { formatEventDate } from './moment-label.ts';

type Schedule = Pick<EventPageSnapshot, 'startsAt' | 'endsAt' | 'timeZone'>;
// Older events have a lifecycle end and a separate calendar start. Keep those
// values until the organizer saves the unified schedule and reviews publication.
export function eventSchedule(
  campaign: Pick<Campaign, 'lifecycle'>,
  calendar: Pick<TicketingSettings, 'startsAt' | 'endsAt' | 'timeZone'>,
): Schedule {
  const lifecycle = campaign.lifecycle;
  if (lifecycle && lifecycle.startsAt !== undefined)
    return {
      startsAt: lifecycle.startsAt,
      endsAt: lifecycle.endsAt ?? null,
      timeZone: lifecycle.timeZone ?? null,
    };
  return {
    startsAt: calendar.startsAt,
    endsAt: lifecycle?.endsAt ?? calendar.endsAt,
    timeZone: lifecycle?.timeZone ?? calendar.timeZone,
  };
}
export function registrationCutoff(
  snapshot: Pick<EventPageSnapshot, 'endsAt'> | null,
  settings: Pick<TicketingSettings, 'endsAt' | 'closesAt'>,
) {
  const deadlines = [
    { at: snapshot?.endsAt, reason: 'Published event end' },
    { at: settings.endsAt, reason: 'Published calendar end' },
    { at: settings.closesAt, reason: 'Registration deadline' },
  ].filter((value): value is { at: string; reason: string } => !!value.at);
  return (
    deadlines.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] ?? null
  );
}
/** The event's time in its own zone, naming the zone only when it differs from the viewer's. */
export function scheduleTime(value: string | null, timeZone: string | null) {
  const start = value ? eventClockInstant(value, timeZone || 'UTC') : NaN;
  return Number.isFinite(start)
    ? formatEventDate(start, timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone, { zone: 'auto' })
    : 'Not set';
}
