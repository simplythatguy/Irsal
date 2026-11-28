/** Every timestamp in Studio: day first, 12-hour clock, the year only when it differs. */

const DAY = 86_400_000;

/** "1:17 PM" in the viewer's zone, or in `timeZone` when given. */
export function clockTime(value: Date | number, timeZone?: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(value);
}

/**
 * When something happened or will, with Today/Yesterday/Tomorrow for the days around now.
 * "Today · 1:17 PM", "31 Oct · 1:17 PM", "2 Jan 2027 · 9:00 AM".
 */
export function momentLabel(value: string | number | Date, options: { now?: number; timeZone?: string } = {}) {
  const time = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(time)) return '';
  const now = options.now ?? Date.now();
  const zone = options.timeZone || undefined;
  const day = (instant: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(instant);
  const clock = clockTime(time, zone);
  const near = { [day(now)]: 'Today', [day(now - DAY)]: 'Yesterday', [day(now + DAY)]: 'Tomorrow' }[day(time)];
  if (near) return `${near} · ${clock}`;
  const sameYear = day(time).slice(0, 4) === day(now).slice(0, 4);
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(time);
  return `${date} · ${clock}`;
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Whole calendar days from `now` to `date`: 0 today, -1 yesterday, 1 tomorrow. */
function dayOffset(date: Date, now: Date) {
  return Math.round((startOfDay(date) - startOfDay(now)) / DAY);
}

export function dayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/** A day heading: Today, Yesterday, Tomorrow, a weekday within the week, otherwise the date. */
export function dayLabel(date: Date, now = new Date()) {
  const offset = dayOffset(date, now);
  if (offset === 0) return 'Today';
  if (offset === -1) return 'Yesterday';
  if (offset === 1) return 'Tomorrow';
  if (Math.abs(offset) < 7) return date.toLocaleDateString('en-GB', { weekday: 'long' });
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** A list-row time: 2m or 3h today, then Yesterday, a short weekday or a short date. */
export function shortTime(date: Date, now = new Date()) {
  const offset = dayOffset(date, now);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (offset === 0 && minutes >= 0) return minutes < 1 ? 'Now' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`;
  if (offset === 0) return clockTime(date);
  if (offset === -1) return 'Yesterday';
  if (Math.abs(offset) < 7) return date.toLocaleDateString('en-GB', { weekday: 'short' });
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** Consecutive runs of items that fall on the same day, in their original order. */
export function groupByDay<T>(items: readonly T[], dateOf: (item: T) => Date, now = new Date()) {
  const groups: { key: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const date = dateOf(item);
    const key = dayKey(date);
    const last = groups.at(-1);
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(date, now), items: [item] });
  }
  return groups;
}

export const viewerZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Whether `zone`'s clock at `at` reads differently from the viewer's own clock. */
export function zoneDiffers(zone: string, at: number = Date.now()) {
  const viewer = viewerZone();
  if (zone === viewer) return false;
  const clock = (timeZone: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  try {
    return clock(zone) !== clock(viewer);
  } catch {
    return true;
  }
}

/** A meta line for display that, when it wraps, breaks before a separator and never leaves one
 * ending a line: "Saturday 14 November" / "· 8:00 PM". Copied or sent text keeps plain spaces. */
export const wrapBeforeSeparators = (line: string) => line.replaceAll(' · ', ' ·\u00a0');

/** " · UTC" when `zone`'s clock differs from the viewer's, otherwise nothing. */
export function zoneSuffix(zone: string, at?: number) {
  return zoneDiffers(zone, at) ? ` · ${zone}` : '';
}

/** "2026-11-01": the calendar day an instant falls on in `timeZone`. */
export function localDay(instant: number, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

/**
 * The one way Irsal writes an event date: "Saturday 14 November · 8:00 PM", or "Sat 14 Nov ·
 * 8:00 PM" in rows, with the year only when it is not this year. `zone: 'auto'` names the zone
 * only when its clock differs from the viewer's.
 */
export function formatEventDate(
  start: number,
  timeZone: string,
  {
    end = NaN,
    timed = true,
    zone = false,
    short = false,
    relative = false,
    now = Date.now(),
  }: { end?: number; timed?: boolean; zone?: boolean | 'auto'; short?: boolean; relative?: boolean; now?: number } = {},
): string {
  const year = localDay(start, timeZone).slice(0, 4) !== localDay(now, timeZone).slice(0, 4);
  const near = relative
    ? { [localDay(now, timeZone)]: 'Today', [localDay(now + DAY, timeZone)]: 'Tomorrow' }[localDay(start, timeZone)]
    : undefined;
  const day = near ?? new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: short ? 'short' : 'long',
    day: 'numeric',
    month: short ? 'short' : 'long',
    ...(year ? { year: 'numeric' } : {}),
  })
    .format(start)
    .replace(',', '');
  if (!timed) return day;
  const clock = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
  let time = clock.format(start);
  if (Number.isFinite(end) && localDay(end, timeZone) === localDay(start, timeZone)) {
    const [from, to] = [clock.format(start), clock.format(end)];
    const sameHalf = from.slice(-2) === to.slice(-2);
    time = (sameHalf ? from.slice(0, -3) : from) + '–' + to;
  }
  if (zone === 'auto' ? zoneDiffers(timeZone, start) : zone) time += ' ' + zoneName(timeZone, start);
  return day + ' · ' + time;
}

/** The short name an event time carries after its clock ("UTC", "MST"), as `formatEventDate` prints it. */
export function zoneName(timeZone: string, at: number = Date.now()) {
  return (
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
      .formatToParts(at)
      .find((part) => part.type === 'timeZoneName')?.value ?? timeZone
  );
}

/** A saved instant in the viewer's own time zone, written the same way. */
export function formatLocalDate(value: string | number) {
  return formatEventDate(typeof value === 'number' ? value : Date.parse(value), viewerZone());
}
