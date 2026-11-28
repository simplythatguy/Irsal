// Reads an event brief the way people type one ("Zack & Ashley's Wedding Nove 10
// 6pm until 10pm @ Burj Khalifa") for the offline assistant stand-in. Every
// `text` is a verbatim excerpt of the brief, so poster lettering stays exact;
// the numbers are what a saved schedule uses.
import { zonedStartsAt } from '../event-dates.ts';

export type Clock = { hour: number; minute: number };

export type BriefDate = { text: string } & (
  | { kind: 'calendar'; month: number; day: number; year?: number }
  | { kind: 'weekday'; weekday: number; next: boolean }
  | { kind: 'relative'; days: number }
);

export type BriefTime = { text: string; start: Clock; end?: Clock };

export type Brief = {
  title?: string;
  date?: BriefDate;
  time?: BriefTime;
  venue?: string;
};

type Span = { start: number; end: number };

const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY =
  /\b(?:(next|this)\s+)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?\b\.?,?/gi;
const RELATIVE = /\b(today|tonight|tomorrow)\b/i;

function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length]!;
}

/** A month from a full, abbreviated or misspelled name ("Nove", "Sept", "Novemeber"). */
export function monthIndex(word: string) {
  const token = word.toLowerCase().replace(/\.$/, '');
  if (!/^\p{L}{3,}$/u.test(token)) return -1;
  const prefix = MONTH_NAMES.findIndex((name) => name.startsWith(token));
  if (prefix >= 0) return prefix;
  if (token.length < 5) return -1;
  const allowed = token.length < 7 ? 1 : 2;
  return MONTH_NAMES.findIndex(
    (name) => name[0] === token[0] && editDistance(token, name) <= allowed,
  );
}

const DAY = /(\d{1,2})(?:st|nd|rd|th)?\b/iy;
const YEAR = /,?\s*(20\d{2})\b/y;

function stickyAt(pattern: RegExp, text: string, at: number) {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

/** "Nov 10th", "10 Nov", "the 10th of November", with an optional year and weekday before it. */
function findCalendarDate(text: string) {
  for (const word of text.matchAll(/\p{L}+\.?/gu)) {
    const month = monthIndex(word[0]);
    if (month < 0) continue;
    const wordStart = word.index;
    const wordEnd = wordStart + word[0].length;
    let span: Span | undefined;
    let day = 0;
    const after = stickyAt(/[ \t]*,?[ \t]*(?:the[ \t]+)?/iy, text, wordEnd)!;
    const following = stickyAt(DAY, text, wordEnd + after[0].length);
    // A number after the month that starts a time ("Nov 7pm", "10 Nov 6 to 10") is not its day.
    const startsTime = /^\s*(?::\d|[ap]\.?\s?m\b|(?:-|–|to|until|till)\s*\d)/i;
    if (following && !startsTime.test(text.slice(wordEnd + after[0].length + following[0].length))) {
      day = Number(following[1]);
      span = { start: wordStart, end: wordEnd + after[0].length + following[0].length };
    } else {
      const before = /(?:^|[^\d:])(\d{1,2})(?:st|nd|rd|th)?[ \t]*(?:of[ \t]+)?$/i.exec(text.slice(0, wordStart));
      if (before) {
        day = Number(before[1]);
        span = { start: wordStart - before[0].length + before[0].indexOf(before[1]!), end: wordEnd };
      }
    }
    if (!span || day < 1 || day > 31) continue;
    const year = stickyAt(YEAR, text, span.end);
    if (year) span.end += year[0].length;
    const lead = /(?:(?:next|this)\s+)?\b(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?\.?,?\s+(?:the\s+)?$/i.exec(
      text.slice(0, span.start),
    );
    if (lead) span.start -= lead[0].length;
    return {
      span,
      date: {
        kind: 'calendar' as const,
        month,
        day,
        ...(year ? { year: Number(year[1]) } : {}),
        text: text.slice(span.start, span.end).replace(/[.,]$/, ''),
      },
    };
  }
  return undefined;
}

function findLooseDate(text: string): { span: Span; date: BriefDate } | undefined {
  const weekday = text.matchAll(WEEKDAY).next().value;
  if (weekday)
    return {
      span: { start: weekday.index, end: weekday.index + weekday[0].length },
      date: {
        kind: 'weekday',
        weekday: WEEKDAYS.indexOf(weekday[2]!.slice(0, 3).toLowerCase()),
        next: weekday[1]?.toLowerCase() === 'next',
        text: weekday[0].replace(/[.,]$/, ''),
      },
    };
  const relative = RELATIVE.exec(text);
  if (!relative) return undefined;
  return {
    span: { start: relative.index, end: relative.index + relative[0].length },
    date: {
      kind: 'relative',
      days: relative[1]!.toLowerCase() === 'tomorrow' ? 1 : 0,
      text: relative[0],
    },
  };
}

// ---------------------------------------------------------------- time

type Stated = Clock & { meridiem?: 'am' | 'pm'; text: string };

const CLOCK =
  /\b(noon|midday|midnight|(\d{1,2})(?::(\d{2})|\.(\d{2})(?=\s*[ap]\.?m))?(?:\s*([ap])(?:\.\s?m\.?|\s?m\b))?)/iy;
const JOIN = /\s*(?:-|–|—|to|until|till|til|'til|through|thru)\s*/iy;

function clockAt(text: string, at: number): Stated | undefined {
  const match = stickyAt(CLOCK, text, at);
  if (!match) return undefined;
  const named = match[1]!.toLowerCase();
  if (named === 'midnight') return { hour: 0, minute: 0, meridiem: 'am', text: match[0] };
  if (named === 'noon' || named === 'midday') return { hour: 12, minute: 0, meridiem: 'pm', text: match[0] };
  const hour = Number(match[2]);
  const minute = Number(match[3] ?? match[4] ?? 0);
  const meridiem = match[5] ? (match[5].toLowerCase() === 'p' ? 'pm' : 'am') : undefined;
  if (minute > 59 || hour > (meridiem ? 12 : 23) || (meridiem && hour === 0)) return undefined;
  return { hour, minute, meridiem, text: match[0] };
}

const to24 = (hour: number, meridiem: 'am' | 'pm') => (hour % 12) + (meridiem === 'pm' ? 12 : 0);
const minutes = (clock: Clock) => clock.hour * 60 + clock.minute;
const forward = (from: Clock, to: Clock) => (minutes(to) - minutes(from) + 1440) % 1440 || 1440;

/** The am or pm reading of a bare hour that gives the shortest event beside `other`. */
function nearest(bare: Stated, other: Clock, bareIsEnd: boolean): Clock {
  if (bare.hour > 12 || bare.hour === 0) return bare;
  const readings = (['am', 'pm'] as const).map((meridiem) => ({ hour: to24(bare.hour, meridiem), minute: bare.minute }));
  const gap = (clock: Clock) => (bareIsEnd ? forward(other, clock) : forward(clock, other));
  return readings.reduce((best, clock) => (gap(clock) < gap(best) ? clock : best));
}

/** A bare start with no stated meridiem anywhere is an evening hour, as events usually are. */
const settle = (clock: Stated): Clock =>
  clock.meridiem
    ? { hour: to24(clock.hour, clock.meridiem), minute: clock.minute }
    : clock.hour >= 1 && clock.hour <= 11
      ? { hour: clock.hour + 12, minute: clock.minute }
      : clock;

/** "9 to 5" with no am or pm: an end that is a smaller hour than the start closes a daytime
 * event, so the start is morning (12 is noon) and the end afternoon. "6 to 10" stays evening. */
function daytime(first: Stated, second: Stated): { start: Clock; end: Clock } | undefined {
  if (first.meridiem || second.meridiem) return undefined;
  if (first.hour < 1 || first.hour > 12 || second.hour < 1 || second.hour >= first.hour) return undefined;
  return {
    start: { hour: first.hour, minute: first.minute },
    end: { hour: to24(second.hour, 'pm'), minute: second.minute },
  };
}

const explicit = (clock: Stated) => !!clock.meridiem || /:|\.|noon|midday|midnight/i.test(clock.text);

function findTime(text: string, taken: Span[]): { span: Span; time: BriefTime } | undefined {
  for (let at = 0; at < text.length; at++) {
    if (at > 0 && /[\p{L}\d]/u.test(text[at - 1]!)) continue;
    if (taken.some((span) => at >= span.start && at < span.end)) continue;
    const first = clockAt(text, at);
    if (!first) continue;
    let end = at + first.text.length;
    const join = stickyAt(JOIN, text, end);
    const second = join ? clockAt(text, end + join[0].length) : undefined;
    const lead = /\b(?:at|from|starting|starts|doors|@)\s*$/i.test(text.slice(0, at));
    if (second && (explicit(first) || explicit(second) || /\w/.test(join![0]) || lead)) {
      end += join![0].length + second.text.length;
      const range: { start: Clock; end?: Clock } = daytime(first, second) ?? {
        start: first.meridiem || !second.meridiem ? settle(first) : nearest(first, settle(second), false),
      };
      const start = range.start;
      const finish = range.end ?? (second.meridiem ? settle(second) : nearest(second, start, true));
      return {
        span: { start: at, end },
        time: { text: text.slice(at, end), start, end: finish },
      };
    }
    if (explicit(first) || (lead && first.hour >= 1 && first.hour <= 12))
      return { span: { start: at, end }, time: { text: first.text, start: settle(first) } };
  }
  return undefined;
}

// ---------------------------------------------------------------- venue

const STOP = /^(?:on|from|with|for|this|next|until|till|to|at|starting|tonight|today|tomorrow|and|bring|join|rsvp|free|tickets?|night|noon|dawn|dusk|sunset|sunrise|home|door|morning|afternoon|evening|moment|end|start|last|same|time)$/i;
const SMALL = /^(?:a|an|and|at|by|for|in|of|on|or|the|to|with|&)$/i;

/** "live music night" as a name: "Live Music Night", with short joining words kept small. */
const titleCase = (words: string) =>
  words.replace(/\S+/gu, (word, at: number) =>
    at > 0 && SMALL.test(word) ? word.toLowerCase() : word[0]!.toUpperCase() + word.slice(1),
  );
const CONNECTOR = /^(?:of|the|de|du|la|le|del|da|&)$/i;

function venueWords(text: string, start: number, taken: Span[], loose: boolean) {
  const words: { text: string; end: number }[] = [];
  const pattern = /[^\s,;:!?()"“”]+/gy;
  pattern.lastIndex = start;
  for (let at = start; ; ) {
    const gap = /[ \t]*/y;
    gap.lastIndex = at;
    gap.exec(text);
    pattern.lastIndex = gap.lastIndex;
    const match = pattern.exec(text);
    if (!match || taken.some((span) => match.index >= span.start && match.index < span.end)) break;
    const word = match[0].replace(/\.$/, '');
    const capital = /^[\p{Lu}\d]/u.test(word);
    if (!loose && !capital && !CONNECTOR.test(word)) break;
    if (STOP.test(word)) break;
    if (monthIndex(word) >= 0 && /^\s*\d/.test(text.slice(pattern.lastIndex))) break;
    words.push({ text: word, end: match.index + word.length });
    at = pattern.lastIndex;
    if (match[0].endsWith('.') || words.length === 6) break;
  }
  while (words.length && CONNECTOR.test(words.at(-1)!.text)) words.pop();
  return words;
}

function findVenue(text: string, taken: Span[]): { span: Span; venue: string } | undefined {
  for (const marker of text.matchAll(/(?:^|\s)(@\s*|(?:at|in)\s+)(?:(the)\s+)?/giu)) {
    const markerStart = marker.index + marker[0].indexOf(marker[1]!);
    if (taken.some((span) => markerStart >= span.start && markerStart < span.end)) continue;
    // A brief typed all in lowercase names its place in lowercase too.
    const lowercase = text === text.toLowerCase();
    const loose = marker[1]!.startsWith('@') || lowercase;
    const from = marker.index + marker[0].length;
    // "at the warehouse" in an ordinary sentence names a place by its common noun.
    const common = marker[2] === 'the' && !loose && /^\p{Ll}/u.test(text.slice(from));
    const words = venueWords(text, from, taken, loose || common);
    if (!words.length || (!loose && /^\d/.test(text[from]!))) continue;
    const span = { start: markerStart, end: words.at(-1)!.end };
    if (common) return { span, venue: 'The ' + titleCase(text.slice(from, span.end)) };
    // "at The Roxy" keeps its capital article; "@the corner cafe" drops it.
    const venueStart = marker[2] === 'The' ? marker.index + marker[0].lastIndexOf('The') : from;
    return { span, venue: text.slice(venueStart, span.end) };
  }
  return undefined;
}

// ---------------------------------------------------------------- title

const POLITE = /^\s*(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?/i;
const REQUEST =
  /^(?:(make|create|design|generate|draw|do|build|plan)\s+(?:me\s+|us\s+)?)?(?:(?:an?|the)\s+)?(?:(?:new|another|simple)\s+)?(?:(poster|flyer|design|artwork|image|graphic|event)s?\b\s*)?(?:(for|about|announcing)\b\s*)?[:\-–]?\s*/i;

/** Where the event's own words begin: after "Make a poster for", never inside a name like "Design Week". */
function nameStart(text: string) {
  const polite = text.match(POLITE)![0].length;
  const request = text.slice(polite).match(REQUEST)!;
  const [, verb, noun, purpose] = request;
  return polite + ((verb && (noun || purpose)) || (noun && purpose) ? request[0].length : 0);
}
const TITLE_END = /\s+(?:on|from|with|for|this|next|starting|featuring|hosted)\b|\s+-\s|[.,;:!?()\n]/i;
const LEADING = /^(?:[-–—,:]|on|at|from|in)\s+/i;
const TRAILING = /\s+(?:on|at|in|from|this|next|starting|the|@|-|–|—|&)$/i;
const QUOTED = /["“]([^"“”\n]{2,80})["”]/;

function cleanTitle(segment: string) {
  let rest = segment;
  const end = rest.search(TITLE_END);
  if (end >= 0) rest = rest.slice(0, end);
  rest = rest.trim().replace(LEADING, '').replace(/^the\s+/, '').trim();
  while (TRAILING.test(rest)) rest = rest.replace(TRAILING, '').trim();
  const words = rest.split(/\s+/).slice(0, 8).join(' ');
  // "A live music night" describes the event; its name is "Live Music Night".
  const described = /^an?\s+(?=\p{Ll})/iu.exec(words);
  return described ? titleCase(words.slice(described[0].length)) : words;
}

/** The organizer's own name for the event: quoted, else the first words that are not a date, time or place. */
function findTitle(text: string, taken: Span[]) {
  const quoted = text.match(QUOTED)?.[1]?.trim();
  if (quoted) return quoted;
  let at = nameStart(text);
  for (const span of [...taken].sort((a, b) => a.start - b.start)) {
    if (span.end <= at) continue;
    const title = cleanTitle(text.slice(at, Math.max(at, span.start)));
    if (title) return title;
    at = Math.max(at, span.end);
  }
  return cleanTitle(text.slice(at)) || undefined;
}

export function parseBrief(text: string): Brief {
  const calendar = findCalendarDate(text);
  const taken: Span[] = calendar ? [calendar.span] : [];
  const time = findTime(text, taken);
  if (time) taken.push(time.span);
  const loose = calendar ? undefined : findLooseDate(text);
  const date = calendar ?? (loose && !taken.some((span) => loose.span.start < span.end && span.start < loose.span.end) ? loose : undefined);
  if (loose && date === loose) taken.push(loose.span);
  const venue = findVenue(text, taken);
  if (venue) taken.push(venue.span);
  const title = findTitle(text, taken);
  return {
    ...(title ? { title } : {}),
    ...(date ? { date: date.date } : {}),
    ...(time ? { time: time.time } : {}),
    ...(venue ? { venue: venue.venue } : {}),
  };
}

// ---------------------------------------------------------------- schedule

/** The wall clock `zone` shows at `at`, as a UTC timestamp of those fields. */
function wallAt(at: number, zone: string) {
  const f = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
      .formatToParts(at)
      .map((part) => [part.type, Number(part.value)]),
  );
  return Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute);
}

/** The instant a wall-clock time names in `zone`. */
function zonedInstant(wall: number, zone: string) {
  const first = wall - (wallAt(wall, zone) - wall);
  return wall - (wallAt(first, zone) - first);
}

const DEFAULT_START: Clock = { hour: 19, minute: 0 };
const DAY_MS = 86_400_000;

/**
 * The stated date and times in the host's zone, each written as its clock time
 * with the zone's offset, as `update_schedule` saves them. A date without a year
 * is its next occurrence; an end at or before the start is the next day. No
 * stated date means no schedule, so the default one stays.
 */
export function briefSchedule(brief: Brief, zone = 'UTC', now = new Date()) {
  const { date } = brief;
  if (!date) return null;
  const start = brief.time?.start ?? DEFAULT_START;
  const wall = (year: number, month: number, day: number, clock: Clock) =>
    Date.UTC(year, month, day, clock.hour, clock.minute);
  const today = new Date(wallAt(now.getTime(), zone));
  let base: { year: number; month: number; day: number };
  if (date.kind === 'calendar') {
    let year = date.year ?? today.getUTCFullYear();
    if (!date.year && zonedInstant(wall(year, date.month, date.day, start), zone) < now.getTime()) year++;
    base = { year, month: date.month, day: date.day };
  } else {
    let ahead = date.kind === 'relative' ? date.days : (date.weekday - today.getUTCDay() + 7) % 7;
    if (date.kind === 'weekday' && ahead === 0) {
      const passed = zonedInstant(wall(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), start), zone) < now.getTime();
      if (date.next || passed) ahead = 7;
    }
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) + ahead * DAY_MS);
    base = { year: day.getUTCFullYear(), month: day.getUTCMonth(), day: day.getUTCDate() };
  }
  const startWall = wall(base.year, base.month, base.day, start);
  const end = brief.time?.end;
  const endWall = end && wall(base.year, base.month, base.day, end) + (minutes(end) <= minutes(start) ? DAY_MS : 0);
  const exact = (at: number) => zonedStartsAt(new Date(zonedInstant(at, zone)).toISOString(), zone);
  return { startsAt: exact(startWall), endsAt: endWall ? exact(endWall) : null };
}
