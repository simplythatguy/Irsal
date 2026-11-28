import type { Campaign } from './document.ts';
import { eventClockInstant } from './event-dates.ts';
import { localDay } from './moment-label.ts';

/** The saved event's name, date, time and place as a poster prints them ("Live Music Night",
 * "Tuesday 10 November", "6–10 PM", "Burj Khalifa"). The name is the headline whenever the event
 * has one, so a later sentence about the poster never becomes its lettering. The others are
 * offered only when the organizer's own words state that kind of fact, so a default schedule they
 * never chose is never printed. */
export type PosterEventFacts = { name?: string; date?: string; time?: string; place?: string };

const PLACEHOLDER_NAME = /^(?:untitled(?: event| design)?|new design)$/i;

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\\p{L}*\\.?';
const STATES_DATE = new RegExp(
  `\\b${MONTH}\\s+\\d{1,2}\\b|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}|\\b(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|rsday|urday)?\\b|\\b(?:today|tonight|tomorrow)\\b|\\b\\d{1,2}[/.]\\d{1,2}\\b`,
  'iu',
);
const STATES_TIME =
  /\b\d{1,2}(?::\d{2})?\s*[ap]\.?m\b|\b\d{1,2}:\d{2}\b|\b(?:noon|midday|midnight|tonight)\b|\b\d{1,2}\s*(?:-|–|to|until|till)\s*\d{1,2}\b|(?:\bat|\bfrom|@)\s*\d{1,2}(?![\d:/]|\s*(?:st|nd|rd|th)\b|\s+\p{L}{2,}(?<!\b(?:on|in|at|this|next|tonight|today|tomorrow)))/iu;
const STATES_PLACE = /@|\b(?:at|in)\s+\p{L}/iu;

function clockParts(instant: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return {
    clock: parts.minute === '00' ? parts.hour! : `${parts.hour}:${parts.minute}`,
    meridiem: (parts.dayPeriod ?? '').toUpperCase(),
  };
}

function timeLine(start: number, end: number, timeZone: string) {
  const from = clockParts(start, timeZone);
  if (!Number.isFinite(end) || end <= start) return `${from.clock} ${from.meridiem}`;
  const to = clockParts(end, timeZone);
  return from.meridiem === to.meridiem
    ? `${from.clock}–${to.clock} ${to.meridiem}`
    : `${from.clock} ${from.meridiem}–${to.clock} ${to.meridiem}`;
}

function dateLine(start: number, timeZone: string, now: number) {
  const year = localDay(start, timeZone).slice(0, 4) !== localDay(now, timeZone).slice(0, 4);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(year ? { year: 'numeric' } : {}),
  })
    .format(start)
    .replace(',', '');
}

export function posterEventFacts(
  event: Pick<Campaign, 'event' | 'lifecycle' | 'eventLocation'>,
  words: readonly string[],
  now = Date.now(),
): PosterEventFacts | undefined {
  const said = words.join('\n');
  const facts: PosterEventFacts = {};
  const name = (event.event.title ?? '').trim();
  if (name && !PLACEHOLDER_NAME.test(name)) facts.name = name.slice(0, 150);
  const { startsAt, endsAt, timeZone } = event.lifecycle ?? {};
  if (startsAt && timeZone) {
    const start = eventClockInstant(startsAt, timeZone);
    if (Number.isFinite(start)) {
      if (STATES_DATE.test(said)) facts.date = dateLine(start, timeZone, now);
      if (STATES_TIME.test(said))
        facts.time = timeLine(start, endsAt ? eventClockInstant(endsAt, timeZone) : NaN, timeZone);
    }
  }
  const place = event.event.venue.trim() || event.eventLocation?.address.label.trim();
  if (place && (STATES_PLACE.test(said) || said.toLowerCase().includes(place.toLowerCase())))
    facts.place = place.slice(0, 150);
  return Object.keys(facts).length ? facts : undefined;
}
