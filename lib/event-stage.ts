import { clockTime, type EventSchedule, type HostFacts, type HostStage } from './event-page-state.ts';
import type { EventAgendaItem, EventTask } from './event-operations.ts';
import type { TicketingSettings } from './event-ticketing.ts';
import type { DiscountOffer } from './event-discounts.ts';
import type { MessageBatchSummary } from './event-messages.ts';
import type { CommunicationReceipt } from './event-communications.ts';
import { ticketSummary } from './event-manage-values.ts';
import { eventClockInstant } from './event-dates.ts';
import { localDay } from './moment-label.ts';
import { PLATFORM_NAMES } from './social-platforms.ts';
import type { PosterDrift } from './poster-facts.ts';

/** Where a stage row opens; each is an existing tool, none writes on its own. */
export type StageDestination =
  | 'tickets'
  | 'questions'
  | 'details'
  | 'page'
  | 'posts'
  | 'discounts'
  | 'share'
  | 'message'
  | 'invite'
  | 'emails'
  | 'plan.run_of_show'
  | 'plan.notes'
  | 'guests.add'
  | 'reports'
  | 'poster';

export type StageIcon =
  | 'share'
  | 'bell'
  | 'now'
  | 'next'
  | 'walk_in'
  | 'report'
  | 'notes'
  | 'poster'
  /** The report's raw platform key; unknown keys fall back to a generic mark. */
  | { platform: string };

export type StageRow =
  /** Draft readiness: a default already set (done) or something missing with its one action. */
  | { kind: 'ready'; id: string; label: string; value: string; detail?: string; to: StageDestination }
  | { kind: 'missing'; id: string; label: string; action: string; to: StageDestination }
  /** A live value in quiet ink. */
  | { kind: 'value'; id: string; icon: StageIcon; label: string; value: string; to: StageDestination }
  /** A nudge whose one action opens a tool. */
  | { kind: 'nudge'; id: string; icon: StageIcon | 'attention'; label: string; action: string; to: StageDestination }
  /** The next Plan task with its in-place completion. */
  | { kind: 'task' };

/**
 * One titled group of rows. `progress` draws the group's track under its title; `after` is a
 * second group shown after it (the recap's wrap-up after its sources).
 */
export type StagePanel = {
  title: string;
  rows: StageRow[];
  progress?: { value: number; max: number };
  after?: { title: string; rows: StageRow[] };
};

export type AttributedPost = {
  id: string;
  platform: string;
  account: string;
  going: number;
  checked_in: number;
};
export type RegistrationDay = { date: string; registrations: number };

/**
 * Reads already returned by the event's GET endpoints. `undefined` means not loaded (or
 * failed), and the row that needs it stays hidden rather than guessing.
 */
export type StageInput = {
  stage: HostStage;
  now: number;
  schedule: EventSchedule;
  facts: Pick<HostFacts, 'going' | 'capacity' | 'checkedIn'>;
  venue: string;
  pinned: boolean;
  slug: string | null;
  /** The public origin's host, such as "irsal.ai". */
  host: string;
  ticketing?: TicketingSettings;
  report?: { daily: RegistrationDay[]; posts: AttributedPost[] };
  discounts?: readonly DiscountOffer[];
  messages?: readonly MessageBatchSummary[];
  emails?: readonly CommunicationReceipt[];
  agenda?: { items: EventAgendaItem[]; current: EventAgendaItem | null; next: EventAgendaItem | null };
  /** The plan has tasks: the next open one, or "All n done." once every one is. */
  hasTasks: boolean;
  reflection?: string;
  /** The poster's own wording no longer matches the saved schedule or place. */
  poster?: PosterDrift | null;
};

const MAX_ROWS = 4;
const DAY = 86400000;
/** No registration for this many days counts as stalled. */
export const STALL_DAYS = 3;
/** Nudges stop this close to the start; there is no time left for a discount to work. */
export const STALL_LEAD_DAYS = 2;

const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`;

export function platformLabel(platform: string) {
  return ((PLATFORM_NAMES as Record<string, string>)[platform] ?? platform).replace(' (Twitter)', '');
}


function questionSummary(settings: TicketingSettings) {
  const count = settings.questions.length;
  return count ? `Name, email and ${plural(count, 'question')}` : 'Name and email';
}

/** "X", "X and LinkedIn", "X, LinkedIn and 2 more". */
function listLabel(names: string[]) {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/**
 * Registrations have stalled when guests did register, none has for `STALL_DAYS` whole
 * days, spots remain and the event is more than `STALL_LEAD_DAYS` away. Returns the day
 * of the last registration, a calendar day in the event's zone as the report groups them.
 */
export function registrationStall(input: {
  now: number;
  startsAt: string | null;
  timeZone?: string | null;
  going: number;
  capacity: number | null;
  daily: readonly RegistrationDay[];
}): string | null {
  const start = input.startsAt ? eventClockInstant(input.startsAt, input.timeZone ?? 'UTC') : NaN;
  if (!Number.isFinite(start) || start - input.now <= STALL_LEAD_DAYS * DAY) return null;
  if (input.going <= 0 || (input.capacity !== null && input.going >= input.capacity)) return null;
  const last = input.daily
    .filter((day) => day.registrations > 0)
    .map((day) => day.date)
    .sort()
    .at(-1);
  if (!last) return null;
  const quiet = (Date.parse(localDay(input.now, input.timeZone || 'UTC') + 'T00:00:00Z') - Date.parse(last + 'T00:00:00Z')) / DAY;
  return quiet >= STALL_DAYS ? last : null;
}

/** "Tuesday" within the last week, otherwise "24 Oct". */
function sinceLabel(day: string, now: number) {
  const time = Date.parse(day + 'T12:00:00Z');
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    ...(now - time < 6 * DAY ? { weekday: 'long' } : { day: 'numeric', month: 'short' }),
  }).format(time);
}

/** "Thu 9:00 AM" in the event's time zone, or "Today 9:00 AM". */
export function sendTimeLabel(sendAt: string, now: number, timeZone: string | null) {
  const zone = timeZone || undefined;
  const time = Date.parse(sendAt);
  const day = (value: number) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(value);
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(time);
  if (day(time) === day(now)) return 'Today ' + clock;
  const weekday = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    ...(time - now < 6 * DAY ? { weekday: 'short' } : { day: 'numeric', month: 'short' }),
  }).format(time);
  return weekday + ' ' + clock;
}

export type ScheduledSend = { sendAt: string; kind: 'message' | 'invitation' | 'reminder' | 'update'; count: number };
export const SEND_NAMES: Record<ScheduledSend['kind'], string> = {
  message: 'Message',
  invitation: 'Invitations',
  reminder: 'Reminder',
  update: 'Update',
};

/** The soonest reviewed message, invitation or guest email still waiting to send. */
export function nextScheduledSend(input: Pick<StageInput, 'now' | 'messages' | 'emails'>): ScheduledSend | null {
  const future = (sendAt: string) => Date.parse(sendAt) > input.now;
  const sends: ScheduledSend[] = (input.messages ?? [])
    .filter((batch) => batch.state === 'confirmed' && !batch.cancelledAt && future(batch.sendAt))
    .map((batch) => ({ sendAt: batch.sendAt, kind: batch.kind, count: batch.recipientCount }));
  const emails = new Map<string, ScheduledSend>();
  for (const email of input.emails ?? []) {
    if (email.state !== 'queued' || email.purpose === 'confirmation' || !future(email.sendAt)) continue;
    const kind = email.purpose === 'reminder' ? 'reminder' : 'update';
    const key = email.sendAt + '|' + kind;
    emails.set(key, { sendAt: email.sendAt, kind, count: (emails.get(key)?.count ?? 0) + 1 });
  }
  return [...sends, ...emails.values()].sort((a, b) => Date.parse(a.sendAt) - Date.parse(b.sendAt))[0] ?? null;
}

function scheduledRow(input: StageInput): StageRow | null {
  const send = nextScheduledSend(input);
  if (!send) return null;
  const people = send.kind === 'invitation' ? plural(send.count, 'person', 'people') : plural(send.count, 'guest');
  return {
    kind: 'value',
    id: 'scheduled',
    icon: 'bell',
    label: `${SEND_NAMES[send.kind]} to ${people}`,
    value: sendTimeLabel(send.sendAt, input.now, input.schedule.timeZone),
    to: send.kind === 'message' ? 'message' : send.kind === 'invitation' ? 'invite' : 'emails',
  };
}

function draftPanel(input: StageInput): StagePanel {
  const rows: StageRow[] = [];
  if (input.ticketing) {
    rows.push({ kind: 'ready', id: 'tickets', label: 'Tickets', value: ticketSummary(input.ticketing, input.facts.capacity), to: 'tickets' });
    rows.push({ kind: 'ready', id: 'questions', label: 'Questions', value: questionSummary(input.ticketing), to: 'questions' });
  }
  if (input.pinned) rows.push({ kind: 'ready', id: 'spot', label: 'Exact spot for directions', value: input.venue, to: 'details' });
  else if (input.venue) rows.push({ kind: 'missing', id: 'spot', label: 'Exact spot for directions', action: 'Add spot', to: 'details' });
  else rows.push({ kind: 'missing', id: 'spot', label: 'Where it happens', action: 'Add place', to: 'details' });
  if (input.ticketing)
    rows.push({
      kind: 'ready',
      id: 'page',
      label: 'Event page',
      value: input.ticketing.listing === 'public' ? 'Listed' : 'Unlisted',
      ...(input.slug ? { detail: `${input.host}/e/${input.slug}` } : {}),
      to: 'page',
    });
  const ready = rows.filter((row) => row.kind === 'ready').length;
  return { title: `Ready to publish · ${ready} of ${rows.length}`, rows, progress: { value: ready, max: rows.length } };
}

/**
 * The posts that brought guests, for the live page's stats line: "Your Instagram and X posts
 * brought 24 guests." Only tracked post links count; nothing is shown without one.
 */
export function postAttribution(posts: readonly AttributedPost[] | undefined): { label: string; going: number } | null {
  const byPlatform = new Map<string, number>();
  for (const post of posts ?? [])
    if (post.going > 0) byPlatform.set(post.platform, (byPlatform.get(post.platform) ?? 0) + post.going);
  if (!byPlatform.size) return null;
  const platforms = [...byPlatform].sort((a, b) => b[1] - a[1]).map(([platform]) => platformLabel(platform));
  const count = (posts ?? []).filter((post) => post.going > 0).length;
  const going = [...byPlatform.values()].reduce((sum, value) => sum + value, 0);
  return { label: `Your ${listLabel(platforms)} ${count === 1 ? 'post' : 'posts'} brought`, going };
}

/**
 * What the This week task row ends in: when its one task is due ("Due Thu", "Due today",
 * "Overdue"), else who has it, else nothing. A stage name is not a value; the row shows it as
 * quiet meta under the title instead. The plan's own count belongs to Plan, not this row.
 * `today` and `task.due` are YYYY-MM-DD in the event's time zone.
 */
export function nextTaskValue(task: Pick<EventTask, 'due' | 'owner'>, today: string): string | null {
  if (task.due) {
    const days = Math.round((Date.parse(task.due + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / DAY);
    if (days < 0) return 'Overdue';
    if (days === 0) return 'Due today';
    if (days === 1) return 'Due tomorrow';
    const format: Intl.DateTimeFormatOptions =
      days < 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short', ...(task.due.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) };
    return 'Due ' + new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...format }).format(Date.parse(task.due + 'T12:00:00Z'));
  }
  return task.owner.trim() || null;
}

/** A poster that still prints the old date, time or place leads; Update opens Poster with the edit. */
function posterRow(input: StageInput): StageRow[] {
  return input.poster
    ? [{ kind: 'nudge', id: 'poster', icon: 'poster', label: input.poster.says, action: 'Update', to: 'poster' }]
    : [];
}

/** This week's work: a stale poster, a stall to act on, the next scheduled send and the next task. */
function livePanel(input: StageInput): StagePanel {
  const rows: StageRow[] = posterRow(input);
  const stall =
    input.report &&
    registrationStall({
      now: input.now,
      startsAt: input.schedule.startsAt,
      timeZone: input.schedule.timeZone,
      going: input.facts.going,
      capacity: input.facts.capacity,
      daily: input.report.daily,
    });
  const paid = !!input.ticketing?.tickets.some((ticket) => ticket.price > 0);
  // A paid event waits for its offers, so the nudge never switches its action after it appears.
  if (stall && input.ticketing && (!paid || input.discounts)) {
    // A free event, or one already discounting, gets its reach back by sharing again.
    const discount = paid && !input.discounts?.some((offer) => offer.enabled);
    rows.push({
      kind: 'nudge',
      id: 'stalled',
      icon: 'attention',
      label: 'Registrations slowed since ' + sinceLabel(stall, input.now),
      action: discount ? 'Offer a discount' : 'Share again',
      to: discount ? 'discounts' : 'share',
    });
  }
  const scheduled = scheduledRow(input);
  if (scheduled) rows.push(scheduled);
  if (input.hasTasks) rows.push({ kind: 'task' });
  return { title: 'This week', rows };
}

function eventDayPanel(input: StageInput): StagePanel {
  const rows: StageRow[] = posterRow(input);
  const cue = (item: EventAgendaItem, id: 'now' | 'next'): StageRow => ({
    kind: 'value',
    id,
    icon: id,
    label: (id === 'now' ? 'Now · ' : 'Next · ') + item.title,
    value: clockTime(item.time) + (item.dayOffset ? ` · Day ${item.dayOffset + 1}` : ''),
    to: 'plan.run_of_show',
  });
  const agenda = input.agenda;
  const cues = !!(agenda?.current || agenda?.next);
  if (agenda?.current) rows.push(cue(agenda.current, 'now'));
  if (agenda?.next) rows.push(cue(agenda.next, 'next'));
  // Without a cue to show, the run of show is still one tap away: added, or every item done.
  if (agenda && !cues)
    rows.push({
      kind: 'value',
      id: 'run_of_show',
      icon: 'next',
      label: 'Run of show',
      value: agenda.items.length ? `All ${agenda.items.length} done` : 'Add',
      to: 'plan.run_of_show',
    });
  rows.push({ kind: 'value', id: 'walk_in', icon: 'walk_in', label: 'Walk-in guest', value: 'Add guest', to: 'guests.add' });
  const scheduled = scheduledRow(input);
  if (scheduled) rows.push(scheduled);
  // The cues carry the run of show's name; without them the rows are the day's own work.
  return { title: cues ? 'Run of show' : 'On the day', rows };
}

function settledPanel(input: StageInput): StagePanel {
  const rows: StageRow[] = [];
  const came = input.facts.checkedIn > 0;
  const sources = (input.report?.posts ?? [])
    .map((post) => ({ post, count: came ? post.checked_in : post.going }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 2);
  for (const { post, count } of sources)
    rows.push({
      kind: 'value',
      id: 'source:' + post.id,
      icon: { platform: post.platform },
      label: [platformLabel(post.platform), post.account].filter(Boolean).join(' · '),
      value: plural(count, 'guest'),
      to: 'posts',
    });
  const wrap: StageRow[] = [];
  // The recap's big count already says how many came, so Report carries no value of its own.
  if (input.facts.going > 0) wrap.push({ kind: 'value', id: 'report', icon: 'report', label: 'Report', value: '', to: 'reports' });
  if (input.reflection !== undefined && !input.reflection.trim())
    wrap.push({ kind: 'value', id: 'notes', icon: 'notes', label: 'Write what worked', value: 'Notes', to: 'plan.notes' });
  if (!rows.length) return { title: 'Wrap up', rows: wrap };
  return { title: 'Where they came from', rows, ...(wrap.length ? { after: { title: 'Wrap up', rows: wrap } } : {}) };
}

const PANELS: Record<HostStage, (input: StageInput) => StagePanel> = {
  draft: draftPanel,
  live: livePanel,
  event_day: eventDayPanel,
  settled: settledPanel,
};

/** Up to four live rows for the event's moment; a row appears only when its data exists. */
export function stagePanel(input: StageInput): StagePanel {
  const panel = PANELS[input.stage](input);
  const rows = panel.rows.slice(0, MAX_ROWS);
  const room = MAX_ROWS - rows.length;
  const result: StagePanel = { ...panel, rows };
  delete result.after;
  if (panel.after && room > 0) result.after = { ...panel.after, rows: panel.after.rows.slice(0, room) };
  return result;
}

/** Reads each stage needs beyond the page's own registration, guests, plan and posts. */
export const STAGE_READS: Record<HostStage, readonly ('ticketing' | 'report' | 'messages' | 'emails')[]> = {
  draft: ['ticketing'],
  live: ['ticketing', 'report', 'messages', 'emails'],
  event_day: ['messages', 'emails'],
  settled: ['report'],
};
