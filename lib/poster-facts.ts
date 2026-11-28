import type { DesignCanvas } from './document.ts';
import { eventWallClock } from './event-dates.ts';
import { clockTime, legacyEventStart, type EventSchedule } from './event-page-state.ts';

export type PosterFacts = NonNullable<NonNullable<DesignCanvas['generation']>['facts']>;

/** What the poster still says that the saved event no longer does, and the edit that fixes it. */
export type PosterDrift = { says: string; request: string };

const DAY = 86_400_000;
/** "7 PM", "7:30 PM": a clock as a poster prints it. */
const printedClock = (instant: number) => clockTime(new Date(instant).toISOString().slice(11, 16)).replace(':00 ', ' ');
const words = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The facts a poster was made from: its own, or for a new size, its source's, since a size keeps
 * its source's wording.
 */
export function posterFacts(canvas: DesignCanvas | undefined, canvases: readonly DesignCanvas[]): PosterFacts | null {
  for (let current = canvas, hops = 0; current && hops < 12; hops++) {
    if (!current.sourceCanvasId) return current.generation?.facts ?? null;
    const sourceId = current.sourceCanvasId;
    current = canvases.find((candidate) => candidate.id === sourceId);
  }
  return null;
}

/**
 * Compares the wording a poster was made from with the saved schedule and place. Only wording that
 * reads as one day or one clock time is compared; anything else is never claimed to differ.
 */
export function posterDrift(
  facts: PosterFacts | null,
  schedule: EventSchedule,
  venue: string,
  now: number,
): PosterDrift | null {
  if (!facts) return null;
  const says: string[] = [];
  const changes: string[] = [];
  const printed = legacyEventStart({ date: facts.date, time: facts.time }, now);
  if (schedule.startsAt && printed) {
    const wall = Date.parse(eventWallClock(schedule.startsAt, schedule.timeZone || 'UTC') + 'Z');
    if (Number.isFinite(wall)) {
      if (Math.floor(printed.start / DAY) !== Math.floor(wall / DAY)) {
        says.push(new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(printed.start));
        changes.push(
          'the date to ' +
            new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(wall),
        );
      }
      if (printed.timed && printed.start % DAY !== wall % DAY) {
        says.push(printedClock(printed.start));
        changes.push('the time to ' + clockTime(new Date(wall).toISOString().slice(11, 16)));
      }
    }
  }
  if (words(facts.venue) && words(venue) && words(facts.venue) !== words(venue)) {
    says.push(facts.venue.trim());
    changes.push('the place to ' + venue.trim());
  }
  if (!changes.length) return null;
  const list = changes.length === 1 ? changes[0] : changes.slice(0, -1).join(', ') + ' and ' + changes.at(-1);
  return {
    says: 'Poster says ' + says.join(', '),
    request: `Update the poster: change ${list}. Keep everything else the same.`,
  };
}
