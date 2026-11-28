import { eventEndCandidates, eventEndLocal } from './event-management.ts';

const OFFSET = /[+-]\d{2}:\d{2}$/;

/** "2026-11-14T20:00:00" from any ISO form, seconds filled and fractions dropped. */
function localPart(value: string) {
  const [, minute, second = '00'] = value.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?/) ?? [];
  return `${minute}:${second}`;
}

/**
 * The wall clock a saved instant names in its zone. An explicit offset is the
 * organizer's own clock and is read as written, so every runtime prints the
 * same time whatever zone rules it ships; only a UTC instant consults them.
 */
export function eventWallClock(startsAt: string, timeZone: string) {
  return OFFSET.test(startsAt)
    ? localPart(startsAt)
    : eventEndLocal(startsAt, timeZone);
}

function withOffset(local: string, instant: number) {
  const minutes = Math.round((Date.parse(local + 'Z') - instant) / 60_000);
  const sign = minutes < 0 ? '-' : '+';
  const pad = (value: number) => String(Math.floor(Math.abs(value))).padStart(2, '0');
  return `${local}${sign}${pad(minutes / 60)}:${pad(minutes % 60)}`;
}

/**
 * A start written as a clock time with its zone's offset, as every schedule
 * writer saves it: a UTC instant gets this runtime's reading, a stated clock
 * time keeps its clock.
 */
export function zonedStartsAt(value: string, timeZone: string) {
  if (OFFSET.test(value)) return normalizeZonedStart(value, timeZone) ?? value;
  const at = Date.parse(value);
  return withOffset(eventEndLocal(new Date(at).toISOString(), timeZone), at);
}

function offsetAt(instant: number, timeZone: string) {
  return Date.parse(eventEndLocal(new Date(instant).toISOString(), timeZone) + 'Z') - instant;
}

/**
 * Keeps a stated wall clock and gives it this runtime's offset for that clock.
 * Returns null when the clock does not exist in the zone (a daylight-saving gap).
 * Throws for an offset the zone has not used within a year either side: that
 * is a wrong zone, not another tz data version.
 */
export function normalizeZonedStart(value: string, timeZone: string) {
  if (!OFFSET.test(value)) return value;
  const local = localPart(value);
  const stated = Date.parse(value);
  const statedOffset = Date.parse(local + 'Z') - stated;
  if (offsetAt(stated, timeZone) === statedOffset) return value;
  const year = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((quarter) => offsetAt(stated + quarter * 91 * 86_400_000, timeZone));
  if (!year.includes(statedOffset))
    throw new Error('The datetime offset must match its time zone.');
  const candidates = eventEndCandidates(local, timeZone).map(Date.parse);
  if (!candidates.length) return null;
  return candidates.includes(stated) ? value : withOffset(local, candidates[0]);
}

/**
 * The instant this runtime's clock in `timeZone` shows the saved clock time.
 * Displays format this, so a browser and a Worker with different zone rules
 * print the same clock time for one saved start.
 */
export function eventClockInstant(value: string, timeZone: string) {
  if (!OFFSET.test(value)) return Date.parse(value);
  try {
    return Date.parse(normalizeZonedStart(value, timeZone) ?? value);
  } catch {
    return Date.parse(value);
  }
}

/**
 * What a schedule editor shows for a saved start and end: each one's clock time in the event's
 * zone, read as written, and the instant this runtime gives that clock, which picks the right
 * occurrence when the clocks repeat an hour.
 */
export function scheduleClock(schedule: { startsAt: string | null; endsAt: string | null; timeZone: string | null }) {
  const zone = schedule.timeZone;
  const clock = (value: string | null) => (value && zone ? eventWallClock(value, zone) : '');
  const instant = (value: string | null) => (value ? new Date(eventClockInstant(value, zone ?? 'UTC')).toISOString() : '');
  return {
    start: clock(schedule.startsAt),
    end: clock(schedule.endsAt),
    startOccurrence: instant(schedule.startsAt),
    endOccurrence: instant(schedule.endsAt),
  };
}

/** Display the exact event-local start time once an organizer supplies it. */
export function publicEventDate(
  startsAt: string | null,
  timeZone: string | null,
) {
  if (!startsAt || !Number.isFinite(Date.parse(startsAt))) return {};
  const wall = new Date(eventWallClock(startsAt, timeZone || 'UTC') + 'Z');
  const options = { timeZone: 'UTC' };
  return {
    date: new Intl.DateTimeFormat('en', {
      ...options,
      dateStyle: 'long',
    }).format(wall),
    time: new Intl.DateTimeFormat('en', {
      ...options,
      timeStyle: 'short',
    }).format(wall),
  };
}

/** The zone whose calendar days a report counts in: the saved schedule's when this runtime knows it, else UTC. */
export function reportZone(timeZone: string | null | undefined) {
  if (!timeZone) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}
