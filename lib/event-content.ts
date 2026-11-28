import {
  editLayer,
  type Campaign,
  type EventDetails,
  type EventTextUpdate,
  type Layer,
} from './document.ts';

const normalized = (text: string) =>
  text.normalize('NFKC').replace(/\s+/g, ' ').trim();
const sameWords = (a: string, b: string) =>
  normalized(a).toLocaleLowerCase() === normalized(b).toLocaleLowerCase();
const fieldLimits: Record<keyof EventDetails, number> = {
  title: 150,
  organizer: 200,
  date: 200,
  time: 150,
  venue: 300,
  description: 2500,
  website: 500,
};

/** Replace a whole fact, allowing authored line breaks without matching inside words. */
function replaceFact(source: string, before: string, after: string) {
  if (!before.trim()) return source;
  const escaped = before
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s+');
  return source.replace(
    new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu'),
    () => after,
  );
}

function updateRecord(
  event: EventDetails,
  patch: Partial<EventDetails>,
): EventDetails {
  let description = event.description;
  for (const field of Object.keys(patch) as (keyof EventDetails)[])
    if (field !== 'description' && patch[field] !== undefined)
      description = replaceFact(description, event[field], patch[field]!);
  return {
    ...event,
    description: description.length <= 2500 ? description : event.description,
    ...patch,
  };
}

function addUpdate(
  updates: EventTextUpdate[],
  id: string,
  before: string,
  after: string,
) {
  const existing = updates.find((item) => item.id === id);
  const original = existing?.before ?? before;
  const rest = updates.filter((item) => item.id !== id);
  return sameWords(original, after)
    ? rest
    : [...rest, { id, before: original, after }].slice(-60);
}

function fieldPatch(
  layer: Layer,
  before: string,
  after: string,
  event: EventDetails,
): Partial<EventDetails> {
  const id = layer.id.toLowerCase();
  if (layer.role === 'title')
    return after.trim() ? { title: normalized(after).slice(0, 150) } : {};
  if (layer.role === 'organizer') return { organizer: after.slice(0, 200) };
  if (id === 'date') {
    // A separate time is retained when the user edited only a date. When a
    // combined block loses its time, do not silently retain the obsolete time.
    const lines = after.trim().split(/\n/);
    const combinedBefore = !!event.time && !sameWords(before, event.date);
    return lines.length > 1
      ? {
          date: lines[0].slice(0, 200),
          time: lines.slice(1).join(' ').slice(0, 150),
        }
      : { date: after.slice(0, 200), ...(combinedBefore ? { time: '' } : {}) };
  }
  if (id === 'time') return { time: after.slice(0, 150) };
  if (id === 'venue' || id === 'location')
    return { venue: after.slice(0, 300) };
  if (id === 'description') return { description: after };
  // Stable IDs are preferred, but older saved posters use arbitrary text IDs.
  for (const field of ['date', 'time', 'venue', 'website'] as const)
    if (event[field] && sameWords(before, event[field]))
      return { [field]: after.slice(0, fieldLimits[field]) };
  if (
    layer.role === 'cta' &&
    (!event.website || before.includes(event.website))
  ) {
    const link = after
      .match(
        /(?:https?:\/\/|www\.)[^\s<>]+|(?<![@\w])(?:[a-z\d-]+\.)+[a-z]{2,}(?:\/[^\s<>]*)?/i,
      )?.[0]
      ?.replace(/[.,!;،)]+$/, '');
    return { website: link ?? '' };
  }
  return {};
}

/** Run once at the editing boundary, including single-ratio edits and external editor tools. */
export function reconcileEventContent(
  previous: Campaign,
  next: Campaign,
): Campaign {
  if (
    previous.id !== next.id ||
    previous.activeCanvasId !== next.activeCanvasId ||
    previous.document === next.document
  )
    return next;
  // Explicit fields from the event form/AI take precedence. Still advance an
  // existing amendment when its text changes again, so it cannot go stale.
  const explicitRecord =
    JSON.stringify(previous.event) !== JSON.stringify(next.event);
  let event = next.event;
  let updates = next.eventUpdates ?? [];
  const seen = new Set<string>();
  const locked = new Set(
    [
      previous.document.layers,
      ...Object.values(previous.document.overrides),
    ].flatMap((group) =>
      (group ?? []).filter((layer) => layer.locked).map((layer) => layer.id),
    ),
  );
  const originalText = previous.document.layers
    .filter((layer) => layer.type === 'text')
    .map((layer) => layer.text ?? '');
  const groups = [
    { before: previous.document.layers, after: next.document.layers },
    ...Object.entries(next.document.overrides).map(([format, after]) => ({
      before:
        previous.document.overrides[
          format as keyof typeof previous.document.overrides
        ] ?? previous.document.layers,
      after: after ?? [],
    })),
  ];
  for (const group of groups)
    for (const layer of group.after) {
      if (layer.type !== 'text' || seen.has(layer.id)) continue;
      const old = group.before.find(
        (item) => item.id === layer.id && item.type === 'text',
      );
      const before = old?.text ?? '',
        after = layer.text ?? '';
      if (
        (locked.has(layer.id) && layer.locked !== false) ||
        sameWords(before, after)
      )
        continue;
      if (explicitRecord && !old) continue;
      if (
        !old &&
        (originalText.some((text) => sameWords(text, after)) ||
          /^(?:your text(?: here)?|new text|add text|text|نص جديد)$/i.test(
            after.trim(),
          ))
      )
        continue;
      seen.add(layer.id);
      if (!explicitRecord) {
        event = updateRecord(event, fieldPatch(layer, before, after, event));
        const description = replaceFact(event.description, before, after);
        if (description.length <= 2500) event = { ...event, description };
      }
      updates = addUpdate(updates, layer.id, before, after);
    }
  if (!seen.size) return next;
  return {
    ...next,
    event,
    eventUpdates: updates,
    ...(event.title !== previous.event.title ? { name: event.title } : {}),
  };
}

/** The caption source is current facts plus text amendments, never the original chat or artwork. */
export function captionSource(
  campaign: Pick<Campaign, 'event' | 'eventUpdates'>,
) {
  return {
    event: campaign.event,
    ...(campaign.eventUpdates?.length
      ? { eventUpdates: campaign.eventUpdates }
      : {}),
  };
}

export function eventFingerprint(
  campaign: Pick<Campaign, 'event' | 'eventUpdates'>,
) {
  const source = JSON.stringify([
    Object.keys(fieldLimits).map((key) =>
      normalized(campaign.event[key as keyof EventDetails]),
    ),
    [...(campaign.eventUpdates ?? [])]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((item) => [
        item.id,
        normalized(item.before),
        normalized(item.after),
      ]),
  ]);
  let hash = BigInt('0xcbf29ce484222325');
  const prime = BigInt('0x100000001b3');
  for (let i = 0; i < source.length; i++)
    hash = BigInt.asUintN(64, (hash ^ BigInt(source.charCodeAt(i))) * prime);
  return 'event-v1-' + hash.toString(16).padStart(16, '0');
}

export function captionIsStale(campaign: Campaign, platform: string) {
  return (
    !!campaign.captions[platform] &&
    campaign.captionBases?.[platform] !== eventFingerprint(campaign)
  );
}

/** Refresh matching destination copies, while preserving independently edited captions. */
export function acceptCaption(
  campaign: Campaign,
  platform: string,
  caption: string,
): Campaign {
  const basis = eventFingerprint(campaign),
    previous = campaign.captions[platform];
  return {
    ...campaign,
    captions: { ...campaign.captions, [platform]: caption },
    captionBases: { ...campaign.captionBases, [platform]: basis },
    destinations: campaign.destinations.map((destination) =>
      destination.platform === platform &&
      destination.placement === 'post' &&
      destination.caption === previous
        ? { ...destination, caption, captionBasis: basis }
        : destination,
    ),
  };
}

export function updateEvent(
  campaign: Campaign,
  patch: Partial<EventDetails>,
): Campaign {
  const event = updateRecord(campaign.event, patch);
  let document = campaign.document;
  let updates = campaign.eventUpdates ?? [];
  for (const l of document.layers) {
    let text: string | undefined;
    if ('title' in patch && l.role === 'title') text = event.title;
    if (('date' in patch || 'time' in patch) && l.id === 'date')
      text = [event.date, event.time].filter(Boolean).join('\n');
    if ('venue' in patch && l.id === 'venue') text = event.venue;
    if ('organizer' in patch && l.role === 'organizer') text = event.organizer;
    if ('description' in patch && l.id === 'description')
      text = event.description;
    if ('website' in patch && l.role === 'cta' && campaign.event.website)
      text = replaceFact(l.text ?? '', campaign.event.website, event.website);
    if (text !== undefined) {
      document = editLayer(document, 'portrait', l.id, { text }, true);
      if (!sameWords(l.text ?? '', text))
        updates = addUpdate(updates, l.id, l.text ?? '', text);
    }
  }
  return {
    ...campaign,
    event,
    eventUpdates: updates,
    document,
    ...('title' in patch ? { name: event.title } : {}),
  };
}
