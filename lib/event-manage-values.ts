import { eventBudget, planProgress, type EventPlan, type EventRegistration } from './event-operations.ts';
import type { TicketingSettings } from './event-ticketing.ts';
import { eventClockInstant } from './event-dates.ts';
import type { DiscountOffer } from './event-discounts.ts';
import type { ReadinessCheck } from './event-readiness.ts';
import type { StudioNavigationDestination } from './studio-navigation.ts';
import { formatMoney } from './event-money.ts';
import type { EventSchedule, HostStage } from './event-page-state.ts';

/**
 * A row's live state. `needs` asks for the host (blue ink); `result` is an outcome earned (green).
 * `progress` draws a track under the text; `done` counts toward Get ready's progress when set.
 */
export type ManageValue = {
  text: string;
  tone?: 'needs' | 'result';
  progress?: { value: number; max: number };
  done?: boolean;
};

export type ManageValueKey =
  | 'details'
  | 'tickets'
  | 'questions'
  | 'page'
  | 'plan'
  | 'poster'
  | 'branding'
  | 'posts'
  | 'invitations'
  | 'emails'
  | 'discounts'
  | 'share-accounts'
  | 'check-in'
  | 'run-of-show'
  | 'sessions'
  | 'hub'
  | 'reports'
  | 'orders'
  | 'thank-you'
  | 'notes';

export type ManageValues = Partial<Record<ManageValueKey, ManageValue>>;

/** Everything is optional past the event's own fields: a read that has not arrived shows no value. */
export type ManageFacts = {
  stage: HostStage;
  schedule: EventSchedule;
  /** Saved free-text date, used when the exact schedule is not set. */
  date: string;
  venue: string;
  posters: number;
  organization?: string;
  ownBranding: boolean;
  /** `undefined` follows the organization default; `[]` means none. */
  accountIds?: readonly string[];
  registration?: Pick<EventRegistration, 'state' | 'capacity' | 'registered'> | null;
  ticketing?: TicketingSettings | null;
  shared?: number;
  /** Guests the event's own post links brought. */
  postGuests?: number;
  checkedIn?: number;
  /** Paid orders, when the guest read holds every guest. */
  orders?: number;
  sources?: number;
  /** Registrations in the last seven days. */
  recent?: number;
  invitations?: { sent: number; accepted: number };
  /** "Reminder Thu 9:00 AM": the soonest send still waiting. */
  scheduled?: string | null;
  /** Receipt and update emails already sent to guests. */
  emailsSent?: number;
  discounts?: readonly DiscountOffer[];
  stalled?: boolean;
  readiness?: readonly Pick<ReadinessCheck, 'status'>[];
  sessions?: { enabled: boolean; count: number };
  hub?: { enabled: boolean };
  plan?: EventPlan | null;
};

const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`;

/** "Fri 30 Oct" from the exact schedule, else the saved wording. */
function shortDate(schedule: EventSchedule, fallback: string) {
  const start = schedule.startsAt ? eventClockInstant(schedule.startsAt, schedule.timeZone || 'UTC') : NaN;
  if (!Number.isFinite(start)) return fallback;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: schedule.timeZone || 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(start)
    .replace(',', '');
}

/** "Free · 150 spots" before anyone registers, "From $12 · 108 left" after, "Free · Unlimited". */
export function ticketSummary(settings: TicketingSettings, capacity: number | null | undefined, going = 0) {
  const prices = settings.tickets.map((ticket) => ticket.price).filter((price) => price > 0);
  const lowest = prices.length ? Math.min(...prices) : 0;
  const price = !lowest
    ? 'Free'
    : (prices.length < settings.tickets.length || new Set(prices).size > 1 ? 'From ' : '') +
      formatMoney(lowest, settings.currency);
  const spots = ticketSpots(settings, capacity);
  if (spots === null) return price + ' · Unlimited';
  if (going <= 0) return price + ' · ' + plural(spots, 'spot');
  return price + ' · ' + (going >= spots ? 'Full' : `${spots - going} left`);
}

function wholeMoney(cents: number, currency: string) {
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    maximumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
}

function planValue(plan: EventPlan): ManageValue | null {
  const progress = planProgress(plan);
  const budget = eventBudget(plan);
  // "4 to do" until one is done, as the event page counts them: a count of nothing done would lead with zero.
  const parts = [
    progress.total && (progress.done ? `${progress.done} of ${progress.total} done` : `${progress.total} to do`),
    budget.estimated &&
      (budget.actual
        ? `${wholeMoney(budget.actual, plan.currency)} of ${wholeMoney(budget.estimated, plan.currency)}`
        : wholeMoney(budget.estimated, plan.currency)),
  ].filter(Boolean);
  if (!parts.length) return null;
  return {
    text: parts.join(' · '),
    ...(progress.total
      ? {
          ...(progress.done ? { progress: { value: progress.done, max: progress.total } } : {}),
          done: progress.done === progress.total,
        }
      : {}),
  };
}

/** Spots the tickets offer: the page's capacity, else the sum of every limited ticket. */
function ticketSpots(settings: TicketingSettings, capacity: number | null | undefined) {
  const limits = settings.tickets.map((ticket) => ticket.capacity);
  return (
    capacity ??
    (limits.length && limits.every((limit) => limit !== null) ? limits.reduce<number>((sum, limit) => sum + (limit ?? 0), 0) : null)
  );
}

/**
 * The value each Manage row shows. A row without anything to report has no entry and folds into
 * More tools, unless it is the leading job's suggested next step (`MANAGE_NEXT`).
 */
export function manageValues(facts: ManageFacts): ManageValues {
  const values: ManageValues = {};
  const set = (key: ManageValueKey, text: string | null | false | undefined, extra: Omit<ManageValue, 'text'> = {}) => {
    if (!text) return;
    const value: ManageValue = { text };
    if (extra.tone) value.tone = extra.tone;
    if (extra.progress) value.progress = extra.progress;
    if (extra.done !== undefined) value.done = extra.done;
    values[key] = value;
  };
  const after = facts.stage === 'settled';
  const going = facts.registration?.registered ?? 0;
  const date = shortDate(facts.schedule, facts.date);
  set('details', [date, facts.venue].filter(Boolean).join(' · '), { done: !!date && !!facts.venue });
  if (facts.ticketing) {
    const spots = ticketSpots(facts.ticketing, facts.registration?.capacity);
    set('tickets', ticketSummary(facts.ticketing, facts.registration?.capacity, going), {
      done: true,
      progress: spots && going ? { value: Math.min(going, spots), max: spots } : undefined,
    });
    if (facts.ticketing.questions.length) set('questions', plural(facts.ticketing.questions.length, 'question'));
  }
  if (facts.registration) {
    const draft = facts.registration.state === 'draft';
    set(
      'page',
      draft
        ? 'Not published'
        : (facts.registration.state === 'open' ? 'Live' : 'Closed') +
            (facts.ticketing ? (facts.ticketing.listing === 'public' ? ' · Listed' : ' · Unlisted') : ''),
      { tone: draft ? 'needs' : undefined, done: !draft },
    );
  }
  const plan = facts.plan && planValue(facts.plan);
  if (plan) values.plan = plan;
  set('poster', facts.posters ? plural(facts.posters, 'size') : 'Make one', { tone: facts.posters ? undefined : 'needs', done: !!facts.posters });
  if (facts.ownBranding) set('branding', 'Event brand');
  if (facts.shared)
    set('posts', `${facts.shared} live` + (facts.postGuests ? ' · ' + plural(facts.postGuests, 'guest') : ''), { tone: 'result' });
  if (facts.invitations?.sent)
    set(
      'invitations',
      `${facts.invitations.sent} sent` + (facts.invitations.accepted ? ` · ${facts.invitations.accepted} accepted` : ''),
      { tone: facts.invitations.accepted ? 'result' : undefined },
    );
  set('emails', facts.scheduled || (facts.emailsSent ? `${facts.emailsSent} sent` : null));
  const offers = facts.discounts?.filter((offer) => offer.enabled).length ?? 0;
  if (offers) set('discounts', plural(offers, 'offer'));
  else if (facts.stalled && facts.ticketing?.tickets.some((ticket) => ticket.price > 0))
    set('discounts', 'Registrations slowed · add one', { tone: 'needs' });
  if (facts.accountIds !== undefined) set('share-accounts', facts.accountIds.length ? plural(facts.accountIds.length, 'account') : 'None');
  const came = facts.checkedIn ?? 0;
  if (facts.stage === 'event_day' && going)
    set('check-in', `${came} of ${going} in`, {
      tone: came >= going ? 'result' : undefined,
      progress: { value: Math.min(came, going), max: going },
    });
  else if (facts.readiness?.length) {
    const open = facts.readiness.filter((check) => check.status === 'attention').length;
    set('check-in', open ? `${plural(open, 'thing')} to check` : 'Ready', { tone: open ? 'needs' : 'result' });
  }
  if (facts.plan?.agenda.length) set('run-of-show', plural(facts.plan.agenda.length, 'item'));
  if (facts.sessions?.enabled && facts.sessions.count) set('sessions', plural(facts.sessions.count, 'session'));
  if (facts.hub?.enabled) set('hub', 'On');
  // Reports says what only it knows: who came, else this week's pace, else where guests came from.
  // The going count is already the people job's headline and the event page's.
  if (after && came) set('reports', `${came} came` + (going ? ` of ${going}` : ''), { tone: 'result' });
  else if (came && facts.stage !== 'event_day') set('reports', `${came} of ${going} in`);
  else if (facts.recent) set('reports', `${facts.recent} this week`);
  else if (facts.sources && facts.sources > 1) set('reports', `${facts.sources} sources`);
  if (facts.orders) set('orders', plural(facts.orders, 'order'));
  if (after && came) set('thank-you', `Ready for ${plural(came, 'guest')}`, { tone: 'needs' });
  if (facts.plan)
    set('notes', facts.plan.reflection.trim() ? 'Written' : after ? 'Write what worked' : null, {
      tone: after && !facts.plan.reflection.trim() ? 'needs' : undefined,
    });
  return values;
}

/**
 * The one row a leading job keeps while it has nothing to report, because it is the host's next
 * step there, with the words that ask for it. The first silent row in this order is kept.
 */
export const MANAGE_NEXT: Partial<Record<ManageGroupId, readonly (readonly [ManageValueKey, string])[]>> = {
  ready: [
    ['details', 'Add date and place'],
    ['plan', 'Add tasks'],
  ],
  people: [
    ['posts', 'Share it'],
    ['invitations', 'Invite people'],
  ],
  day: [
    ['check-in', 'Check setup'],
    ['run-of-show', 'Draft it'],
  ],
  after: [['notes', 'Write what worked']],
};

export type ManageAction = 'copy' | 'settle' | 'archive' | 'delete' | 'thank';
export type ManageEntry = {
  label: string;
  /** Opens a destination; `thank` opens Message prefilled; the rest run their native review. */
  destination?: StudioNavigationDestination;
  action?: ManageAction;
  value?: ManageValueKey;
};
export type ManageGroupId = 'ready' | 'people' | 'day' | 'after' | 'event';
export type ManageGroup = { id: ManageGroupId; title: string; rows: ManageEntry[] };

/** The job each stage is in; its group leads the list. */
const LEAD: Record<HostStage, ManageGroupId> = {
  draft: 'ready',
  live: 'people',
  event_day: 'day',
  settled: 'after',
};

/**
 * The job that leads: the stage's own, except that a published event whose preparation is still
 * open leads with Get ready until its first guest arrives. Once people are going, bringing more
 * is the job, and "2 going" is its progress.
 */
export function manageLead(stage: HostStage, values: ManageValues, facts: { going: number }): ManageGroupId {
  const preparing = READY_KEYS.some((key) => values[key]?.done === false);
  if (stage === 'live' && preparing && !facts.going) return 'ready';
  return LEAD[stage];
}
const READY_KEYS: readonly ManageValueKey[] = ['details', 'tickets', 'questions', 'page', 'plan', 'poster', 'branding'];

/** Manage grouped by the host's job, the leading group first (the stage's own unless given) and This event last. */
export function manageGroups(input: { stage: HostStage; paid: boolean; settled: boolean; lead?: ManageGroupId }): ManageGroup[] {
  const jobs: ManageGroup[] = [
    {
      id: 'ready',
      title: 'Get ready',
      rows: [
        { label: 'Details', destination: 'event.details', value: 'details' },
        { label: 'Tickets', destination: 'guests.tickets', value: 'tickets' },
        { label: 'Questions', destination: 'guests.form.questions', value: 'questions' },
        { label: 'Event page', destination: 'guests.form.page', value: 'page' },
        { label: 'Plan', destination: 'plan.checklist', value: 'plan' },
        { label: 'Poster', destination: 'canvas', value: 'poster' },
        { label: 'Branding', destination: 'event.branding', value: 'branding' },
      ],
    },
    {
      id: 'people',
      title: 'Bring people',
      rows: [
        { label: 'Posts', destination: 'monitoring.posts', value: 'posts' },
        { label: 'Invitations', destination: 'invite', value: 'invitations' },
        { label: 'Guest emails', destination: 'guests.email', value: 'emails' },
        { label: 'Discounts', destination: 'manage.discounts', value: 'discounts' },
        { label: 'Share accounts', destination: 'event.accounts', value: 'share-accounts' },
      ],
    },
    {
      id: 'day',
      title: 'On the day',
      rows: [
        { label: 'Check-in setup', destination: 'guests.readiness', value: 'check-in' },
        { label: 'Run of show', destination: 'plan.run-of-show', value: 'run-of-show' },
        { label: 'Sessions and agenda', destination: 'guests.sessions', value: 'sessions' },
        { label: 'Attendee hub', destination: 'guests.hub', value: 'hub' },
      ],
    },
    {
      id: 'after',
      title: 'After',
      rows: [
        { label: 'Reports', destination: 'guests.reports', value: 'reports' },
        ...(input.paid ? [{ label: 'Orders', destination: 'guests.orders', value: 'orders' } as const] : []),
        { label: 'Thank-you message', destination: 'message', action: 'thank', value: 'thank-you' },
        { label: 'Notes', destination: 'plan.notes', value: 'notes' },
      ],
    },
  ];
  const lead = input.lead ?? LEAD[input.stage];
  return [
    ...jobs.filter((group) => group.id === lead),
    ...jobs.filter((group) => group.id !== lead),
    {
      id: 'event',
      title: 'This event',
      rows: [
        { label: 'Copy event', action: 'copy' },
        { label: 'Repeat dates', destination: 'manage.series' },
        { label: input.settled ? 'Reopen' : 'Mark as ended', action: 'settle' },
        { label: 'Archive', action: 'archive' },
        { label: 'Delete event', action: 'delete' },
      ],
    },
  ];
}

/** `next` marks the leading job's suggested step, kept although it has nothing to report yet. */
export type ManageItem = ManageEntry & { state?: ManageValue; next?: boolean };
/** The leading group's progress: "3 of 5", "42 going", "12 of 42 in", "38 came". */
export type ManageHeadline = { value: number; rest: string; max: number | null; phrase: string };
export type ManageLayout = {
  lead: { group: ManageGroup; items: ManageItem[]; headline: ManageHeadline | null };
  /**
   * The other jobs, each under its own name with only the rows that have something to report: a
   * job shows when it holds two or more such rows, or one that needs the host.
   */
  groups: { id: ManageGroupId; title: string; items: ManageItem[] }[];
  /** Everything else, in job order, behind one More tools disclosure; a row keeps its value there. */
  more: ManageItem[];
  event: ManageGroup;
};
export type ManageCounts = {
  going: number;
  capacity: number | null;
  checkedIn: number;
  /** The event starts within a week: every job may ask for the host, not only the leading one. */
  eventWeek?: boolean;
};

function headline(lead: ManageGroup, values: ManageValues, facts: ManageCounts): ManageHeadline | null {
  const { going, capacity, checkedIn } = facts;
  switch (lead.id) {
    case 'ready': {
      const counted = lead.rows.flatMap((row) => (row.value && values[row.value]?.done !== undefined ? [values[row.value]!] : []));
      const done = counted.filter((value) => value.done).length;
      return counted.length ? { value: done, rest: ` of ${counted.length}`, max: counted.length, phrase: `${done} of ${counted.length} ready` } : null;
    }
    case 'people':
      if (!going) return null;
      return capacity
        ? { value: going, rest: ` of ${capacity} going`, max: capacity, phrase: `${going} of ${capacity} going` }
        : { value: going, rest: ' going', max: null, phrase: `${going} going` };
    case 'day':
      return going ? { value: checkedIn, rest: ` of ${going} in`, max: going, phrase: `${checkedIn} of ${going} checked in` } : null;
    case 'after':
      return checkedIn ? { value: checkedIn, rest: ' came', max: going >= checkedIn ? going : null, phrase: `${checkedIn} came` } : null;
    default:
      return null;
  }
}

/**
 * Manage as a control room: the leading job first under its progress, with its next step kept;
 * every other job that has something to say under its own name; the rest wait in More tools,
 * values and all. Blue "needs you" ink belongs to the leading job, or to any job in the event's
 * own week.
 */
export function manageLayout(groups: ManageGroup[], values: ManageValues, facts: ManageCounts): ManageLayout {
  const event = groups[groups.length - 1];
  const [lead, ...rest] = groups.slice(0, -1);
  const rows = (group: ManageGroup, leading: boolean): ManageItem[] =>
    group.rows.map((entry) => {
      const value = entry.value && values[entry.value];
      if (!value) return entry;
      const quiet = !leading && !facts.eventWeek && value.tone === 'needs';
      // In a leading Get ready, what is still undone is what needs the host.
      const undone = leading && group.id === 'ready' && value.done === false && !value.tone;
      return { ...entry, state: quiet ? { ...value, tone: undefined } : undone ? { ...value, tone: 'needs' } : value };
    });
  const leadRows = rows(lead, true);
  const next = MANAGE_NEXT[lead.id]?.find(([key]) => !values[key] && lead.rows.some((row) => row.value === key));
  if (next) {
    const at = leadRows.findIndex((row) => row.value === next[0]);
    leadRows[at] = { ...leadRows[at], state: { text: next[1], tone: 'needs' }, next: true };
  }
  const more = leadRows.filter((item) => !item.state);
  const shown: ManageLayout['groups'] = [];
  for (const group of rest) {
    const items = rows(group, false);
    const reported = items.filter((item) => item.state);
    if (reported.length > 1 || reported.some((item) => item.state?.tone === 'needs')) {
      shown.push({ id: group.id, title: group.title, items: reported });
      more.push(...items.filter((item) => !item.state));
    } else more.push(...items);
  }
  return {
    lead: { group: lead, items: leadRows.filter((item) => item.state), headline: headline(lead, values, facts) },
    groups: shown,
    more,
    event,
  };
}

/**
 * Session state whose change shows "Saved." in a Manage row's title area: the time of a save, or
 * a failed autosave's reason and Retry, which stay there until the next save.
 */
export const manageSavedKey = (eventId: string) => 'manage-saved:' + eventId;
/** Session state set by "Edit date & location" so Details opens with its Place fields showing. */
export const detailsPlaceKey = (eventId: string) => 'details-open-place:' + eventId;
export type ManageSaveFailure = { failed: string; retry: () => void };
