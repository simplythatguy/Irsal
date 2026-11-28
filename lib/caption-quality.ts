import type { EventDetails, EventTextUpdate } from './document.ts';
import type { CaptionContext } from './caption-context.ts';
import { unsupportedCurrencyAmounts } from './currency-amounts.ts';
import { captionStyleIssues } from './social-contract.ts';

/** The invitation must still identify its event when the image is hidden. */
export function captionIdentityIssues(caption: string, title: string) {
  const words = (value: string) =>
    value
      .normalize('NFKC')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const name = words(title);
  return name && !` ${words(caption)} `.includes(` ${name} `)
    ? [
        'Include the complete current event name. Ordinary punctuation may replace an em dash.',
      ]
    : [];
}

function links(text: string) {
  return [
    ...text.matchAll(
      /(?:https?:\/\/|www\.)[^\s<>]+|(?<![@\w])(?:[a-z\d-]+\.)+(?:com|org|net|dev|example|test|io|uk|co)(?:\/[^\s<>]*)?/gi,
    ),
  ].map((match) =>
    match[0]
      .replace(/[.,!?:;،؛。)\]»]+$/, '')
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/\/$/, ''),
  );
}

function durations(text: string) {
  const numbers: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    'a couple of': 2,
  };
  return [
    ...text
      .toLowerCase()
      .matchAll(
        /\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a couple of|a few)[ -]+(hours?|minutes?|days?)\b/g,
      ),
  ].map((match) => ({
    text: match[0],
    key: `${numbers[match[1]] ?? match[1]}:${match[2].replace(/s$/, '')}`,
  }));
}

/** Bounded checks for objective mistakes; style and persuasive quality need review. */
export function captionIssues(
  caption: string,
  usedContextIds: string[],
  event: EventDetails,
  context: CaptionContext,
  updates: EventTextUpdate[] = [],
) {
  const issues: string[] = captionStyleIssues(caption);
  const facts = [
    ...Object.values(event),
    ...updates.map((item) => item.after),
  ].join('\n');
  const suppliedDurations = new Set(durations(facts).map((item) => item.key));
  const inventedDurations = durations(caption).filter(
    (item) => !suppliedDurations.has(item.key),
  );
  if (inventedDurations.length)
    issues.push(
      `Do not invent an event duration or countdown. Remove ${inventedDurations.map((item) => item.text).join(', ')} unless explicitly supplied in the event facts.`,
    );
  const unsupportedAmounts = unsupportedCurrencyAmounts(
    [...Object.values(event), ...updates.map((item) => item.after)].join('\n'),
    caption,
  );
  if (unsupportedAmounts.length)
    issues.push(
      `Use only supplied monetary amounts. Remove or correct ${unsupportedAmounts.join(', ')}; do not calculate a new total or price.`,
    );
  const approved = new Set(
    links(
      [...Object.values(event), ...updates.map((item) => item.after)].join(
        '\n',
      ),
    ),
  );
  const currentLinks = new Set(
    links([event.website, ...updates.map((item) => item.after)].join('\n')),
  );
  for (const update of updates)
    for (const old of links(update.before))
      if (!currentLinks.has(old)) approved.delete(old);
  if (links(caption).some((link) => !approved.has(link)))
    issues.push(
      'Remove or correct the unsupplied URL. Use only an exact event URL, never a research-source URL.',
    );
  if (
    usedContextIds.some((id) => !context.items.some((item) => item.id === id))
  )
    issues.push(
      'usedContextIds may contain only IDs from currentContext, or be empty.',
    );
  if (!caption.trim())
    issues.push('Return a complete caption based on the event.');
  return issues;
}

export function usedCaptionContext(
  caption: string,
  ids: string[],
  context: CaptionContext,
) {
  const normalize = (value: string) =>
    value.normalize('NFKC').toLocaleLowerCase();
  return context.items
    .filter(
      (item) =>
        ids.includes(item.id) &&
        normalize(caption).includes(normalize(item.phrase)),
    )
    .map((item) => item.id);
}
