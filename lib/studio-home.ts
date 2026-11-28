import type { DesignRow, WorkspaceIndex } from './workspace.ts';
import { countLabel } from './count-label.ts';
import { eventIsSettled } from './event-workspace.ts';
import { eventClockInstant } from './event-dates.ts';
import { legacyEventStart } from './event-page-state.ts';
import { formatEventDate } from './moment-label.ts';

export type HomeTrailing = { text: string; tone: 'muted' | 'attention' };
export type HomeRow = {
  row: DesignRow;
  /** "7:00 PM · Student Union Courtyard", or whichever half is known. */
  line: string;
  trailing: HomeTrailing;
};
export type HomeDay = {
  key: string;
  title: string;
  /** Muted weekday beside the title; empty for the undated group. */
  weekday: string;
  rows: HomeRow[];
};

function localParts(instant: number, timeZone?: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'long',
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return { key: `${parts.year}-${parts.month}-${parts.day}`, weekday: parts.weekday };
}

type RowStart = { instant: number; timeZone: string | undefined; timed: boolean };

/** The exact schedule, else typed wording that names one day, read as a UTC wall clock. */
function rowStart(row: DesignRow, now: number): RowStart | null {
  const value = row.lifecycle?.startsAt ? eventClockInstant(row.lifecycle.startsAt, row.lifecycle.timeZone || 'UTC') : NaN;
  if (Number.isFinite(value)) return { instant: value, timeZone: row.lifecycle?.timeZone, timed: true };
  const legacy = legacyEventStart({ date: row.date ?? '', time: row.time ?? '' }, now);
  return legacy && { instant: legacy.start, timeZone: 'UTC', timed: legacy.timed };
}

/** "7:00 PM": the start time in the event's own time zone, or '' when untimed. */
export function homeEventTime(row: DesignRow, now: number = Date.now()) {
  const start = rowStart(row, now);
  return !start?.timed
    ? ''
    : new Intl.DateTimeFormat('en-US', {
        timeZone: start.timeZone,
        hour: 'numeric',
        minute: '2-digit',
      }).format(start.instant);
}

/**
 * The leading event's date line, written as the event page writes it: "Today · 8:47–11:47 AM",
 * "Wednesday 4 November · 7:00 PM", or with `short` "Wed 4 Nov · 7:00 PM" for a narrow column.
 */
export function homeLeadWhen(row: DesignRow, now: number, { short = false }: { short?: boolean } = {}) {
  const start = row.lifecycle?.startsAt ? eventClockInstant(row.lifecycle.startsAt, row.lifecycle.timeZone || 'UTC') : NaN;
  if (Number.isFinite(start)) {
    const end = row.lifecycle?.endsAt ? eventClockInstant(row.lifecycle.endsAt, row.lifecycle.timeZone || 'UTC') : NaN;
    return formatEventDate(start, row.lifecycle?.timeZone || 'UTC', { end, relative: true, short, now });
  }
  const legacy = legacyEventStart({ date: row.date ?? '', time: row.time ?? '' }, now);
  return legacy ? formatEventDate(legacy.start, 'UTC', { timed: legacy.timed, relative: true, short, now }) : '';
}

/** "7:00 PM · Venue": the start time in the event's own time zone and its place. */
export function homeEventLine(row: DesignRow, now: number = Date.now()) {
  return [homeEventTime(row, now), row.venue?.trim() ?? ''].filter(Boolean).join(' · ');
}

/** What the leading Home event counts: check-ins on its day, otherwise guests going. */
export type HomeLeadStatus =
  | { kind: 'draft' }
  | { kind: 'day'; count: number; of: number; phrase: string }
  | { kind: 'going'; count: number; capacity: number | null; phrase: string };

export function homeLeadStatus(row: DesignRow, now: number): HomeLeadStatus {
  const page = row.registration;
  if (!page || page.state === 'draft') return { kind: 'draft' };
  if (isEventDay(row, now))
    return {
      kind: 'day',
      count: page.checkedIn,
      of: page.going,
      phrase: `${page.checkedIn} of ${page.going} checked in`,
    };
  const left = page.capacity === null ? null : Math.max(0, page.capacity - page.going);
  return {
    kind: 'going',
    count: page.going,
    capacity: page.capacity,
    phrase: `${page.going}\u00a0going` + (left === null ? '' : ` · ${countLabel(left, 'spot')} left`),
  };
}

/** "2026-11-14": the event's start day in its own time zone, or null when it has no date. */
export function eventDayKey(row: DesignRow, now: number) {
  const start = rowStart(row, now);
  return start && localParts(start.instant, start.timeZone).key;
}

/** True from midnight of the start day in the event's time zone until it ends. */
export function isEventDay(row: DesignRow, now: number) {
  const start = rowStart(row, now);
  if (start === null) return false;
  const end = row.lifecycle?.startsAt && row.lifecycle.endsAt ? eventClockInstant(row.lifecycle.endsAt, row.lifecycle.timeZone || 'UTC') : NaN;
  const startDay = localParts(start.instant, start.timeZone).key;
  // Typed wording has no zone, so its day is compared with the device's day.
  const today = localParts(now, row.lifecycle?.startsAt ? start.timeZone : undefined).key;
  if (Number.isFinite(end)) return today >= startDay && now < end;
  return today === startDay;
}

/** The one trailing word or number on a hosted event's Home row. */
export function homeTrailing(row: DesignRow, now: number, failedPosts = 0): HomeTrailing {
  if (failedPosts > 0)
    return { text: failedPosts === 1 ? 'Post failed' : `${countLabel(failedPosts, 'post')} failed`, tone: 'attention' };
  const page = row.registration;
  if (eventIsSettled(row, now))
    return { text: page && page.state !== 'draft' ? `${page.checkedIn} came` : 'Ended', tone: 'muted' };
  if (!page || page.state === 'draft') return { text: 'Draft', tone: 'muted' };
  if (isEventDay(row, now)) return { text: `${page.checkedIn} of ${page.going} in`, tone: 'muted' };
  return page.going ? { text: `${page.going} going`, tone: 'muted' } : { text: 'Live', tone: 'muted' };
}

/** Rows still shown: active organizations' unarchived events, matching the search and scope. */
export function homeEvents(
  index: WorkspaceIndex,
  { search = '', organizationId = null, teamId = null }: { search?: string; organizationId?: string | null; teamId?: string | null } = {},
) {
  const active = new Set(index.campaigns.filter((group) => !group.archived).map((group) => group.id));
  const query = search.trim().toLocaleLowerCase();
  return index.designs.filter(
    (row) =>
      !row.archived &&
      (!row.campaignId || active.has(row.campaignId)) &&
      (!organizationId || row.campaignId === organizationId) &&
      (!teamId || row.teamId === teamId) &&
      (!query || row.name.toLocaleLowerCase().includes(query) || (row.venue ?? '').toLocaleLowerCase().includes(query)),
  );
}

/**
 * Upcoming and running events grouped by their day in their own time zone: Today, Tomorrow and
 * later days in order, then undated events under No date. Ended events go to Past, newest first.
 */
export function homeGroups(rows: DesignRow[], now: number, failures: ReadonlyMap<string, number> = new Map()) {
  const today = localParts(now).key;
  const tomorrow = localParts(now + 86_400_000).key;
  const days = new Map<string, HomeDay>();
  const past: HomeRow[] = [];
  const starts = new Map(rows.map((row) => [row, rowStart(row, now)]));
  const startOf = (row: DesignRow) => starts.get(row)?.instant ?? null;
  const ordered = [...rows].sort(
    (a, b) => (startOf(a) ?? Infinity) - (startOf(b) ?? Infinity) || b.updated_at.localeCompare(a.updated_at),
  );
  for (const row of ordered) {
    const item: HomeRow = { row, line: homeEventLine(row, now), trailing: homeTrailing(row, now, failures.get(row.id) ?? 0) };
    if (eventIsSettled(row, now)) {
      past.push(item);
      continue;
    }
    const start = starts.get(row);
    const local = start ? localParts(start.instant, start.timeZone) : null;
    const key = local?.key ?? '';
    if (!days.has(key)) {
      const title = !local
        ? 'No date'
        : key === today
          ? 'Today'
          : key === tomorrow
            ? 'Tomorrow'
            : new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(Date.parse(key + 'T12:00:00Z'));
      days.set(key, { key: key || 'undated', title, weekday: local?.weekday ?? '', rows: [] });
    }
    days.get(key)!.rows.push(item);
  }
  past.sort((a, b) => (startOf(b.row) ?? 0) - (startOf(a.row) ?? 0) || b.row.updated_at.localeCompare(a.row.updated_at));
  const undated = days.get('');
  days.delete('');
  return { days: [...days.values(), ...(undated ? [undated] : [])], past };
}
