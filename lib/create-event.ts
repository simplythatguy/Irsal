import type { Campaign } from './document';
import { isGreeting } from './workspace';
import { formatEventDate } from './moment-label';
import { zonedStartsAt } from './event-dates';

/** What one Create entry becomes: nothing, the event name, or a sentence for the assistant. A greeting is
 * never a name, and once the event is named every entry is for the assistant ("more posters" is a request,
 * not a rename); renaming stays with the title and an explicit request. */
export type CreateEntry =
  | { kind: 'empty' }
  | { kind: 'name'; name: string }
  | { kind: 'sentence'; text: string };

const NAME_WORD_LIMIT = 6;
const NAME_CHARACTER_LIMIT = 60;

export function createEntry(value: string, named = false): CreateEntry {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) return { kind: 'empty' };
  const words = text.split(' ').length;
  const sentence =
    named ||
    isGreeting(text) ||
    words > NAME_WORD_LIMIT ||
    text.length > NAME_CHARACTER_LIMIT ||
    /[.,;:!?]\s|[.!?]$/.test(text);
  return sentence ? { kind: 'sentence', text } : { kind: 'name', name: text };
}

/** The next evening at 7 PM in the organizer's zone: today before 5 PM, otherwise tomorrow. */
export function defaultCreateStart(now = new Date()) {
  const start = new Date(now);
  if (now.getHours() >= 17) start.setDate(start.getDate() + 1);
  start.setHours(19, 0, 0, 0);
  return start;
}

/** "Sat 14 Nov · 8:00 PM", the short form the publish review uses too. */
export function createDateLabel(start: Date, timeZone?: string | null, end?: Date | null) {
  return formatEventDate(start.getTime(), timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone, {
    short: true,
    end: end?.getTime() ?? NaN,
  });
}

/** The fields Create saves when it first creates the draft. */
export type CreateDraftFields = {
  name: string;
  /** Exact typed text, kept as the draft's composer text so reopening restores it. */
  text: string;
  startsAt: string;
  timeZone: string;
};

export function createDraftFields(entry: CreateEntry, start: Date): CreateDraftFields | null {
  if (entry.kind === 'empty') return null;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return {
    name: entry.kind === 'name' ? entry.name : '',
    text: entry.kind === 'name' ? entry.name : entry.text,
    startsAt: zonedStartsAt(start.toISOString(), timeZone),
    timeZone,
  };
}

const UNTITLED = 'Untitled event';

/** The values Create shows for a saved draft; `null` means the default is still showing. */
export function createValues(campaign: Campaign | null) {
  const name = campaign && campaign.name !== UNTITLED ? campaign.name.trim() || null : null;
  const startsAt = campaign?.lifecycle?.startsAt ?? null;
  const endsAt = campaign?.lifecycle?.endsAt ?? null;
  const place = campaign?.event.venue.trim() || campaign?.eventLocation?.address.label.trim() || null;
  return { name, startsAt, endsAt, timeZone: campaign?.lifecycle?.timeZone ?? null, place };
}

/** Publish turns solid once the page has a name, a date and a place. */
export function createCanPublish(values: ReturnType<typeof createValues>, hasDate: boolean) {
  return !!values.name && hasDate && !!values.place;
}
