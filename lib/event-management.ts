import type { Campaign, EventDetails } from './document.ts';
import type {
  EventLifecycle,
  EventOrganizationOverrides,
} from './event-workspace.ts';
import type { SocialPlatform } from './social-contract.ts';

export const EVENT_NETWORKS = [
  'instagram',
  'whatsapp',
  'x',
  'youtube',
  'linkedin',
  'discord',
  'slack',
  'tiktok',
] as const satisfies readonly SocialPlatform[];
export function eventConnectionNetworks(
  provider?: 'postproxy' | 'zernio',
): SocialPlatform[] {
  return EVENT_NETWORKS.filter(
    (platform) =>
      provider === 'zernio' ||
      ['instagram', 'linkedin', 'x'].includes(platform),
  );
}

function wallParts(instant: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

/** A display value only. Never parse this wall-clock string with Date. */
export function eventEndLocal(endsAt: string, timeZone: string) {
  const p = wallParts(Date.parse(endsAt), timeZone);
  return `${p.year.padStart(4, '0')}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

/** Find actual instants for a wall time; gaps and repeated DST times are explicit. */
export function eventEndCandidates(local: string, timeZone: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(local))
    throw new Error('Choose a complete end date and time.');
  if (!timeZone || /^[+-]/.test(timeZone))
    throw new Error('Choose a named time zone.');
  const value = local.length === 16 ? local + ':00' : local;
  const nominal = Date.parse(value + 'Z');
  if (
    !Number.isFinite(nominal) ||
    new Date(nominal).toISOString().slice(0, 19) !== value
  )
    throw new Error('Choose a valid end date and time.');
  const offsets = new Set<number>();
  try {
    // Include both sides of DST/date-line transitions, including half-hour offsets.
    for (let hours = -48; hours <= 48; hours += 6) {
      const sample = nominal + hours * 3_600_000;
      offsets.add(
        Date.parse(
          eventEndLocal(new Date(sample).toISOString(), timeZone) + 'Z',
        ) - sample,
      );
    }
  } catch {
    throw new Error('Choose a valid named time zone.');
  }
  return [...offsets]
    .map((offset) => nominal - offset)
    .filter(
      (instant) =>
        eventEndLocal(new Date(instant).toISOString(), timeZone) === value,
    )
    .sort((a, b) => a - b)
    .map((instant) => new Date(instant).toISOString());
}

export function resolveEventEnd(
  local: string,
  timeZone: string,
  selectedInstant?: string,
) {
  const candidates = eventEndCandidates(local, timeZone);
  if (!candidates.length)
    throw new Error(
      'This time does not exist in that time zone because the clocks change. Choose another time.',
    );
  if (candidates.length === 1) return candidates[0];
  if (selectedInstant && candidates.includes(selectedInstant))
    return selectedInstant;
  throw new Error(
    'This time occurs twice because the clocks change. Choose its first or second occurrence.',
  );
}

export type EventDetailsEdit = {
  name: string;
  event: EventDetails;
  eventLocation?: Campaign['eventLocation'];
  campaignId: string | null;
  teamId: string | null;
  lifecycle?: EventLifecycle;
  organizationOverrides: EventOrganizationOverrides;
};

export function eventDetailsValues(campaign: Campaign): EventDetailsEdit {
  return {
    name: campaign.name,
    event: { ...campaign.event },
    eventLocation: campaign.eventLocation
      ? structuredClone(campaign.eventLocation)
      : null,
    campaignId: campaign.campaignId ?? null,
    teamId: campaign.teamId ?? null,
    lifecycle: campaign.lifecycle ? { ...campaign.lifecycle } : undefined,
    organizationOverrides: { ...campaign.organizationOverrides },
  };
}

const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const locationValues = (location: Campaign['eventLocation']) =>
  location
    ? [
        location.address.label,
        location.address.lat,
        location.address.lng,
        location.address.placeId ?? null,
        location.lat,
        location.lng,
      ]
    : null;

/** Merge only edited fields into the latest event; never overwrite a completed job. */
export function applyEventDetailsEdit(
  current: Campaign,
  original: Campaign,
  edit: EventDetailsEdit,
): Campaign {
  if (current.id !== original.id)
    throw new Error('The selected event changed. Reopen event details.');
  if (!edit.name.trim()) throw new Error('Give the event a name.');
  const before = eventDetailsValues(original);
  const latest = eventDetailsValues(current);
  const result = {
    ...current,
    event: { ...current.event },
    organizationOverrides: { ...current.organizationOverrides },
  };
  function check(previous: unknown, next: unknown, currentValue: unknown) {
    if (equal(previous, next)) return false;
    if (!equal(previous, currentValue) && !equal(next, currentValue))
      throw new Error(
        'These event details changed while you were editing. Reopen the dialog to use the latest version.',
      );
    return true;
  }
  for (const field of ['name', 'campaignId', 'teamId', 'lifecycle'] as const) {
    if (check(before[field], edit[field], latest[field]))
      Object.assign(result, { [field]: edit[field] });
  }
  const editedLocation =
    edit.eventLocation === undefined ? before.eventLocation : edit.eventLocation;
  const nextLocation =
    !equal(before.event.venue, edit.event.venue) &&
    equal(
      locationValues(before.eventLocation),
      locationValues(editedLocation),
    )
      ? null
      : editedLocation;
  if (
    check(
      [before.event.venue, locationValues(before.eventLocation)],
      [edit.event.venue, locationValues(nextLocation)],
      [latest.event.venue, locationValues(latest.eventLocation)],
    )
  ) {
    result.event.venue = edit.event.venue;
    result.eventLocation = nextLocation ? structuredClone(nextLocation) : null;
  }
  for (const field of Object.keys(edit.event) as (keyof EventDetails)[]) {
    if (field === 'venue') continue;
    if (check(before.event[field], edit.event[field], latest.event[field]))
      result.event[field] = edit.event[field];
  }
  for (const field of [
    'brandBrief',
    'brandKit',
    'connectedAccountIds',
  ] as const) {
    if (
      check(
        before.organizationOverrides[field],
        edit.organizationOverrides[field],
        latest.organizationOverrides[field],
      )
    ) {
      if (edit.organizationOverrides[field] === undefined)
        delete result.organizationOverrides[field];
      else
        Object.assign(result.organizationOverrides, {
          [field]: edit.organizationOverrides[field],
        });
    }
  }
  // A concurrent team/organization move is a single assignment boundary.
  if (
    (!equal(before.campaignId, edit.campaignId) &&
      !equal(before.teamId, latest.teamId)) ||
    (!equal(before.teamId, edit.teamId) &&
      !equal(before.campaignId, latest.campaignId))
  )
    throw new Error('The event assignment changed. Reopen event details.');
  return result;
}
