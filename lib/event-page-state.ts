import type { PublicEvent } from './event-operations.ts';
import { countLabel } from './count-label.ts';
import { formatMoney } from './event-money.ts';
import { eventClockInstant } from './event-dates.ts';
import { formatEventDate } from './moment-label.ts';
/**
 * The event page has one template. Only the status line under the date and the
 * main button change with the viewer and the moment. This module picks both,
 * for guests and hosts, from plain facts so the table in REDESIGN.md section 2
 * is testable without rendering.
 */

export type StatusTone = 'neutral' | 'action' | 'confirmed' | 'waitlist';

export type StatusLine = {
  text: string;
  tone: StatusTone;
  /** Quoted host note shown under an invitation. */
  quote?: string;
  /** Event-day check-in progress. */
  progress?: { done: number; total: number };
};

export type EventSchedule = {
  startsAt: string | null;
  endsAt: string | null;
  timeZone: string | null;
};

export type EventMoment = 'upcoming' | 'event_day' | 'ended';

function localDay(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * Event day runs from midnight in the event's time zone until the event ends.
 * Without an exact end, the event ends with its local start day.
 */
export function eventMoment(
  schedule: EventSchedule,
  now: number | Date = Date.now(),
): EventMoment {
  const at = Number(now);
  const zone = schedule.timeZone || 'UTC';
  const start = schedule.startsAt ? eventClockInstant(schedule.startsAt, zone) : NaN;
  const end = schedule.endsAt ? eventClockInstant(schedule.endsAt, zone) : NaN;
  if (!Number.isFinite(start)) {
    return Number.isFinite(end) && end <= at ? 'ended' : 'upcoming';
  }
  const today = localDay(at, zone),
    startDay = localDay(start, zone);
  if (Number.isFinite(end)) {
    if (end <= at) return 'ended';
    return today >= startDay ? 'event_day' : 'upcoming';
  }
  if (today > startDay) return 'ended';
  return today === startDay ? 'event_day' : 'upcoming';
}

// Guests

export type GuestRegistration =
  | 'none'
  | 'going'
  | 'waitlist'
  | 'pending_payment'
  | 'cancelled';

export type GuestFacts = {
  moment: EventMoment;
  /** Registration accepts new guests (published page open, sales window open). */
  open: boolean;
  full: boolean;
  waitlistEnabled: boolean;
  /** Places left across visible tickets, or null when unlimited or unknown. */
  spotsLeft: number | null;
  /** "Free", or "From $10" for paid tickets. */
  priceLabel: string;
  /** Only invitation tickets exist; the register sheet asks for the code. */
  invitationOnly: boolean;
  organizer: string;
  registration: GuestRegistration;
  checkedIn: boolean;
  /** A pending private invitation read from the page fragment. */
  invitation: { inviterName: string; note: string | null } | null;
};

export type GuestMainButton =
  | { kind: 'accept'; label: 'Accept' }
  | { kind: 'register'; label: 'Register' }
  | { kind: 'join_waitlist'; label: 'Join waitlist' }
  | { kind: 'my_ticket'; label: 'My ticket' | 'View order' }
  | { kind: 'more_from_organizer'; label: string };

export type GuestPageState = {
  status: StatusLine;
  main: GuestMainButton | null;
  /** Decline sits beside Accept; every other state shows More. */
  beside: 'decline' | 'more';
  /** Which More menu items apply. Report is always present. */
  more: {
    cancelRegistration: boolean;
    leaveWaitlist: boolean;
  };
};

const LOW_SPOTS = 10;

export function guestPageState(facts: GuestFacts): GuestPageState {
  const more = {
    cancelRegistration:
      facts.registration === 'going' && facts.moment !== 'ended',
    leaveWaitlist: facts.registration === 'waitlist' && facts.moment !== 'ended',
  };
  const state = (
    status: StatusLine,
    main: GuestMainButton | null,
    beside: GuestPageState['beside'] = 'more',
  ): GuestPageState => ({ status, main, beside, more });

  if (facts.moment === 'ended') {
    const went = facts.registration === 'going' && facts.checkedIn;
    return state(
      { text: went ? 'Ended · you went' : 'Ended', tone: 'neutral' },
      facts.organizer
        ? {
            kind: 'more_from_organizer',
            label: 'More from ' + facts.organizer,
          }
        : null,
    );
  }
  if (facts.registration === 'going')
    return state(
      { text: 'You’re going', tone: 'confirmed' },
      { kind: 'my_ticket', label: 'My ticket' },
    );
  if (facts.registration === 'waitlist')
    return state({ text: 'You’re on the waitlist', tone: 'waitlist' }, null);
  if (facts.registration === 'pending_payment')
    return state(
      { text: 'Payment pending', tone: 'action' },
      { kind: 'my_ticket', label: 'View order' },
    );
  if (facts.invitation)
    return state(
      {
        text: facts.invitation.inviterName + ' invited you',
        tone: 'action',
        ...(facts.invitation.note ? { quote: facts.invitation.note } : {}),
      },
      { kind: 'accept', label: 'Accept' },
      'decline',
    );
  if (!facts.open)
    return state({ text: 'Registration closed', tone: 'neutral' }, null);
  if (facts.full)
    return facts.waitlistEnabled
      ? state(
          { text: 'Full · waitlist open', tone: 'neutral' },
          { kind: 'join_waitlist', label: 'Join waitlist' },
        )
      : state({ text: 'Full', tone: 'neutral' }, null);
  if (facts.invitationOnly)
    return state(
      { text: 'Tickets by invitation', tone: 'neutral' },
      { kind: 'register', label: 'Register' },
    );
  if (facts.spotsLeft !== null && facts.spotsLeft <= LOW_SPOTS)
    return state(
      {
        text: countLabel(facts.spotsLeft, 'spot') + ' left',
        tone: 'action',
      },
      { kind: 'register', label: 'Register' },
    );
  return state(
    { text: facts.priceLabel, tone: 'neutral' },
    { kind: 'register', label: 'Register' },
  );
}

// Hosts

export type HostFacts = {
  moment: EventMoment;
  /** Settled by its exact end or the host's manual override. */
  settled: boolean;
  /** A reviewed public page exists (open or closed). */
  published: boolean;
  going: number;
  capacity: number | null;
  checkedIn: number;
  /** Posts with a confirmed sent receipt. */
  postsLive: number;
};

export type HostMainButton =
  | { kind: 'publish'; label: 'Publish' }
  | { kind: 'share'; label: 'Share' }
  | { kind: 'check_in'; label: 'Check in' }
  | { kind: 'run_again'; label: 'Run it again' };

/** Quieter outlined actions beside the main button; the rest sit in More. */
export type HostSecondary =
  | { kind: 'invite'; label: 'Invite' }
  | { kind: 'message'; label: 'Message' | 'Message everyone' }
  | { kind: 'thank'; label: 'Thank guests' };

export type HostStage = 'draft' | 'live' | 'event_day' | 'settled';

export type HostPageState = {
  stage: HostStage;
  status: StatusLine;
  main: HostMainButton;
  secondary: HostSecondary[];
};

export function hostStage(facts: Pick<HostFacts, 'moment' | 'settled' | 'published'>): HostStage {
  if (facts.settled) return 'settled';
  if (!facts.published) return 'draft';
  // Settlement follows the existing lifecycle contract (exact end or manual
  // override), so a past event without an exact end stays live like on Home.
  return facts.moment === 'event_day' ? 'event_day' : 'live';
}

export function hostPageState(facts: HostFacts): HostPageState {
  const stage = hostStage(facts);
  switch (stage) {
    case 'draft':
      return {
        stage,
        status: { text: 'Draft · not public', tone: 'neutral' },
        main: { kind: 'publish', label: 'Publish' },
        secondary: [{ kind: 'invite', label: 'Invite' }],
      };
    case 'live': {
      const parts = [facts.going + '\u00a0going'];
      if (facts.capacity !== null)
        parts.push(Math.max(0, facts.capacity - facts.going) + '\u00a0left');
      if (facts.postsLive > 0)
        parts.push(
          countLabel(facts.postsLive, 'post') + ' live',
        );
      return {
        stage,
        status: { text: parts.join(' · '), tone: 'neutral' },
        main: { kind: 'share', label: 'Share' },
        secondary: [
          { kind: 'invite', label: 'Invite' },
          { kind: 'message', label: 'Message' },
        ],
      };
    }
    case 'event_day':
      return {
        stage,
        status: {
          text: `Today · ${facts.checkedIn} of ${facts.going} checked in`,
          tone: 'neutral',
          progress: { done: facts.checkedIn, total: facts.going },
        },
        main: { kind: 'check_in', label: 'Check in' },
        secondary: facts.going > 0 ? [{ kind: 'message', label: 'Message everyone' }] : [],
      };
    case 'settled':
      return {
        stage,
        status: {
          text:
            facts.going > 0
              ? `Ended · ${facts.checkedIn} of ${facts.going} came`
              : 'Ended',
          tone: 'neutral',
        },
        main: { kind: 'run_again', label: 'Run it again' },
        secondary: facts.checkedIn > 0 ? [{ kind: 'thank', label: 'Thank guests' }] : [],
      };
  }
}

/** A saved "18:30" agenda time as "6:30 PM"; anything else is returned unchanged. */
export function clockTime(time: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return time;
  const hour = Number(match[1]);
  if (hour > 23) return time;
  return `${hour % 12 || 12}:${match[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';

function legacyDay(text: string, now: number) {
  const value = text.toLowerCase();
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(value);
  let year: number | null = null;
  let month: number;
  let day: number;
  if (iso) {
    [year, month, day] = [Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])];
  } else {
    // A range of days ("12–14 December") is not one schedule.
    if (/\d\s*(?:[-–]|to)\s*\d/.test(value)) return null;
    const words = new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH}|\\b${MONTH}\\s+${DAY}\\b`).exec(value);
    if (!words) return null;
    month = MONTHS.indexOf(words[2] ?? words[3]);
    day = Number(words[1] ?? words[4]);
    const named = /\b(20\d{2})\b/.exec(value);
    if (named) year = Number(named[1]);
  }
  const weekday = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/.exec(value);
  const thisYear = new Date(now).getUTCFullYear();
  const candidates = year === null ? [thisYear, thisYear + 1] : [year];
  const valid = candidates.filter((y) => new Date(Date.UTC(y, month, day)).getUTCDate() === day);
  const chosen =
    (weekday && valid.find((y) => new Date(Date.UTC(y, month, day)).getUTCDay() === WEEKDAYS.indexOf(weekday[1]))) ??
    valid.find((y) => year !== null || Date.UTC(y, month, day) > now - 60 * 86_400_000);
  return chosen === undefined || month < 0 ? null : Date.UTC(chosen, month, day);
}

function legacyClock(text: string) {
  const value = text.toLowerCase();
  const meridiem = /\b(\d{1,2})(?::([0-5]\d))?\s*(?:[-–]\s*\d{1,2}(?::[0-5]\d)?\s*)?(a\.?m\.?|p\.?m\.?)/.exec(value);
  if (meridiem) {
    const hour = Number(meridiem[1]);
    if (hour < 1 || hour > 12) return null;
    return ((hour % 12) + (meridiem[3].startsWith('p') ? 12 : 0)) * 60 + Number(meridiem[2] ?? 0);
  }
  const clock = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(value);
  return clock ? Number(clock[1]) * 60 + Number(clock[2]) : null;
}

/**
 * Older events keep only typed wording such as "Saturday, December 12, 2026" and "5 PM". When it
 * names one day, this reads it as a wall-clock start (formatted in UTC so the clock is unchanged).
 */
export function legacyEventStart(
  wording: { date: string; time: string },
  now: number = Date.now(),
): { start: number; timed: boolean } | null {
  const day = legacyDay(wording.date, now);
  if (day === null) return null;
  const minutes = legacyClock(wording.time) ?? legacyClock(wording.date);
  return { start: day + (minutes ?? 0) * 60_000, timed: minutes !== null };
}

/**
 * "Friday 30 October · 7:00–10:00 PM" from the exact schedule, else from saved wording that names
 * one day. Other wording is returned as typed unless `wording` is false. `zone` applies to an
 * exact schedule only.
 */
export function eventDateLine(
  schedule: EventSchedule,
  fallback: { date: string; time: string },
  {
    wording = true,
    now = Date.now(),
    zone = false,
    relative = true,
  }: { wording?: boolean; now?: number; zone?: boolean | 'auto'; relative?: boolean } = {},
): string {
  const eventZone = schedule.timeZone || 'UTC';
  const start = schedule.startsAt ? eventClockInstant(schedule.startsAt, eventZone) : NaN;
  if (Number.isFinite(start))
    return formatEventDate(start, eventZone, {
      end: schedule.endsAt ? eventClockInstant(schedule.endsAt, eventZone) : NaN,
      relative,
      zone,
      now,
    });
  const legacy = legacyEventStart(fallback, now);
  if (legacy) return formatEventDate(legacy.start, 'UTC', { timed: legacy.timed, now });
  return wording ? [fallback.date, fallback.time].filter(Boolean).join(' · ') : '';
}

/** The status line's price: Free, one price, or From the lowest visible price. */
export function eventPriceLabel(event: PublicEvent): string {
  const prices = (event.ticketing?.tickets ?? [])
    .filter((ticket) => !ticket.hidden)
    .map((ticket) => ticket.price);
  if (!prices.length || Math.max(...prices) === 0) return 'Free';
  const currency = event.ticketing?.currency ?? 'cad';
  const minimum = Math.min(...prices);
  if (minimum === 0) return 'Free';
  return (minimum === Math.max(...prices) ? '' : 'From ') + formatMoney(minimum, currency);
}

/** Places left across visible open tickets, or null when any is unlimited. */
export function eventSpotsLeft(event: PublicEvent): number | null {
  const open = (event.ticketing?.tickets ?? []).filter(
    (ticket) => !ticket.hidden && ticket.available && !ticket.full,
  );
  if (!open.length || open.some((ticket) => ticket.remaining === null)) return null;
  return open.reduce((sum, ticket) => sum + (ticket.remaining ?? 0), 0);
}

export function publicPageState(
  event: PublicEvent,
  now: number,
  viewer: Pick<GuestFacts, 'registration' | 'checkedIn' | 'invitation'>,
): GuestPageState {
  const visibleTickets = event.ticketing?.tickets.filter((ticket) => !ticket.hidden) ?? [];
  return guestPageState({
    moment: eventMoment(event, now),
    open: event.open,
    full:
      event.full ||
      (visibleTickets.length > 0 && visibleTickets.every((ticket) => ticket.full)),
    waitlistEnabled: event.ticketing?.waitlistEnabled !== false,
    spotsLeft: eventSpotsLeft(event),
    priceLabel: eventPriceLabel(event),
    invitationOnly: !visibleTickets.length && !!event.ticketing?.hasHiddenTickets,
    organizer: event.organizer,
    ...viewer,
  });
}
