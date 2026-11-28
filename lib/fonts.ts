import catalog from './font-catalog.json' with { type: 'json' };

export type FontId = keyof typeof catalog;
export type FontFace = {
  file: string;
  weight: string;
  style: string;
  unicodeRange: string;
};
export type FontInfo = {
  label: string;
  family: string;
  category: string;
  description: string;
  weights: number[];
  styles: string[];
  faces: FontFace[];
  license: string;
  source: string;
  use?: 'text' | 'display';
  tags?: string[];
};
export const FONT_CATALOG = catalog as Record<FontId, FontInfo>;
export const FONT_IDS = Object.keys(catalog) as [FontId, ...FontId[]];
export const FONT_FAMILIES = Object.fromEntries(
  FONT_IDS.map((id) => [
    id,
    `${JSON.stringify(catalog[id].family)}, ${catalog[id].category === 'Serif' ? 'Georgia, serif' : ['Mono', 'Pixel'].includes(catalog[id].category) ? 'monospace' : 'Arial, sans-serif'}`,
  ]),
) as Record<FontId, string>;
export const FONT_CATEGORIES = [
  'All',
  'Sans',
  'Serif',
  'Display',
  'Condensed',
  'Handwritten',
  'Script',
  'Mono',
  'Pixel',
  'Arabic',
] as const;
export function isRtlText(text = '') {
  const firstLetter = text.match(/[A-Za-z\u0600-\u06ff]/)?.[0] ?? '';
  return /[\u0600-\u06ff]/.test(firstLetter);
}
/** Arabic joining must not be broken by Latin display letter spacing. */
export function textTracking(text = '', tracking = 0) {
  return /\p{Script=Arabic}/u.test(text) ? 0 : tracking;
}
export function fontWeight(font: FontId, requested: number) {
  if (FONT_CATALOG[font].faces.some((face) => face.weight.includes(' ')))
    return Math.max(
      Math.min(...FONT_CATALOG[font].weights),
      Math.min(Math.max(...FONT_CATALOG[font].weights), requested),
    );
  return FONT_CATALOG[font].weights.reduce((best, value) =>
    Math.abs(value - requested) < Math.abs(best - requested) ? value : best,
  );
}
export function fontStyle(font: FontId, italic?: boolean) {
  return italic && FONT_CATALOG[font].styles.includes('italic')
    ? 'italic'
    : 'normal';
}
export const TYPOGRAPHY_GUIDANCE = `Use one expressive voice for the headline and a legible supporting voice. Contrast structure, width or texture deliberately; two nearly identical sans families create noise. One family with distinct weight and scale can be the strongest solution. Pair a high-contrast serif with a restrained sans, a pixel face with clear sans details, or a condensed headline with open text. Choose by the event's content, culture and emotional tone. Consider x-height and apparent size, not equal numeric sizes. Reserve pixel, very wide, hairline and compressed display faces for SHORT LARGE titles; never use them for event details. No more than two families per poster, except a third when required for Arabic. Set Arabic tracking to 0, preserve shaping and use an Arabic family for Arabic text. Use true available weights and italics. Avoid thin small text, justified short blocks and excessive all-caps. Change composition, line breaks, typographic voice, scale and image relationship between new concepts; a different font alone is not a new design.`;
export const ARABIC_TYPOGRAPHY_GUIDANCE = `For Arabic, compose in the script's own rhythm. Explore genuinely different structures from the supplied shortlist: geometric or humanist contemporary lettering, broad compact display forms, fluid Naskh, expressive Ruqaa, or an informal rounded voice. Match the event's content and emotional tone; no single family or display/supporting pair is the default. A well-chosen family at contrasting scales can be enough. Reserve display faces for short large headlines and choose a reading face for practical facts. Choose by the event, not religion alone. Preserve connected Unicode words, zero tracking, actual supported weights, dots and diacritics. Give calligraphic forms generous measured vertical space; do not use compressed Latin line-height. No faux italic, stretched glyphs or letters split into separate layers. Choose purposeful phrase breaks and right-aligned optical edges when suitable; never reverse strings or mirror photographs. Keep Latin URLs as coherent readable runs. Place the whole headline and every detail on quiet contrasting fields, not across faces or busy texture. Do not make every Arabic event use an arch, crescent, gold or a centered stack.`;
// A compact complete index keeps a growing library out of every model's prose
// budget. Brief-specific shortlists carry the useful character descriptions.
export const FONT_PROMPT = FONT_CATEGORIES.filter(
  (category) => category !== 'All',
)
  .map(
    (category) =>
      `${category}: ${FONT_IDS.filter(
        (id) => FONT_CATALOG[id].category === category,
      )
        .map((id) => `${id}=${FONT_CATALOG[id].label}`)
        .join('; ')}`,
  )
  .join('\n');

const legacyReading = new Set([
  'source-serif',
  'newsreader',
  'libre-baskerville',
  'lora',
  'arabic',
  'noto-sans-arabic',
  'cairo',
  'amiri',
  'plex-arabic',
]);
export function isReadingFont(id: FontId) {
  const font = FONT_CATALOG[id];
  return font.use
    ? font.use === 'text'
    : (font.category === 'Sans' && id !== 'plex-condensed') ||
        legacyReading.has(id);
}

function fontScore(seed: string, id: string) {
  let hash = 2166136261;
  for (const char of seed + id)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

export function fontHints(text: string) {
  let remaining = text.toLowerCase();
  const found = new Set<FontId>();
  // Consume full names first: "IBM Plex Sans Arabic" must not also nominate
  // IBM Plex Sans or the legacy generic "arabic" alias.
  for (const id of [...FONT_IDS].sort(
    (a, b) => FONT_CATALOG[b].label.length - FONT_CATALOG[a].label.length,
  )) {
    const name = FONT_CATALOG[id].label.toLowerCase();
    const pattern = new RegExp(
      `(?<![a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`,
      'g',
    );
    if (pattern.test(remaining)) {
      found.add(id);
      remaining = remaining.replace(pattern, ' '.repeat(name.length));
    }
  }
  for (const id of FONT_IDS) {
    if (['bold', 'modern', 'editorial', 'arabic', 'grotesk'].includes(id))
      continue;
    if (new RegExp(`(^|[^a-z-])${id}([^a-z-]|$)`, 'i').test(remaining))
      found.add(id);
  }
  return FONT_IDS.filter((id) => found.has(id));
}

/** Broad, relevant choice without duplicating hundreds of enums per copy block. */
export function fontShortlist(
  text: string,
  seed = text,
  preferred: FontId[] = [],
) {
  const arabic = /\p{Script=Arabic}/u.test(text);
  const moods = [
    /conference|summit|research|health|business|professional|مؤتمر|ندوة/i.test(
      text,
    )
      ? 'professional'
      : '',
    /family|kids|children|games|comedy|playful|carnival|أطفال|عائل/i.test(text)
      ? 'playful'
      : '',
    /poetry|literary|dinner|gala|jazz|wedding|exhibition|elegant|شعر|أمسية|إفطار/i.test(
      text,
    )
      ? 'elegant'
      : '',
    /tech|developer|code|hackathon|robot|تقنية|برمج/i.test(text)
      ? 'technical'
      : '',
  ].filter(Boolean);
  const relevant = FONT_IDS.filter((id) =>
    arabic
      ? FONT_CATALOG[id].category === 'Arabic'
      : FONT_CATALOG[id].category !== 'Arabic',
  );
  const rank = (id: FontId) =>
    moods.reduce(
      (score, mood) =>
        score +
        (FONT_CATALOG[id].tags?.includes(mood) ||
        FONT_CATALOG[id].description.toLowerCase().includes(mood)
          ? 1
          : 0),
      0,
    );
  const ordered = [...relevant].sort(
    (a, b) => rank(b) - rank(a) || fontScore(seed, a) - fontScore(seed, b),
  );
  const selected = new Set(preferred.filter((id) => relevant.includes(id)));
  (arabic
    ? ['rakkas', 'plex-arabic', 'cairo']
    : ['inter', 'modern', 'source-sans', 'bold']
  ).forEach((id) => selected.add(id as FontId));
  // Keep distinct structures available, instead of selecting only the highest
  // scoring mood and ending with a dozen near-identical sans faces.
  for (const category of arabic
    ? ['Arabic']
    : ['Sans', 'Serif', 'Display', 'Condensed', 'Handwritten', 'Script'])
    ordered
      .filter((id) => FONT_CATALOG[id].category === category)
      .slice(0, arabic ? 12 : 2)
      .forEach((id) => selected.add(id));
  ordered
    .filter(isReadingFont)
    .slice(0, arabic ? 8 : 10)
    .forEach((id) => selected.add(id));
  for (const id of ordered) {
    if (selected.size >= 32) break;
    selected.add(id);
  }
  // Latin URLs need a suitable companion in Arabic compositions.
  if (arabic)
    ['inter', 'source-sans', 'modern'].forEach((id) =>
      selected.add(id as FontId),
    );
  // Coverage above is deliberate; presentation order must not turn the same
  // safety fonts into an implicit recommendation on every request. Explicitly
  // requested families retain priority, with a stable varied order after them.
  const explicit = new Set(preferred.filter((id) => selected.has(id)));
  return [
    ...explicit,
    ...[...selected]
      .filter((id) => !explicit.has(id))
      .sort((a, b) => fontScore(seed, a) - fontScore(seed, b)),
  ].slice(0, 40);
}

export function describeFonts(ids: FontId[]) {
  return ids
    .map((id) => {
      const font = FONT_CATALOG[id];
      return `${id} (${font.label}): ${font.description}; weights ${font.weights.join('/')}; ${font.styles.join('/')}; ${isReadingFont(id) ? 'title or supporting copy' : 'display only'}`;
    })
    .join('\n');
}

/** Fresh exploration order prevents the first catalog entry becoming a default template. */
export function typographyExploration(
  seed: string,
  recent: string[] = [],
  brief = '',
) {
  const ordered = fontShortlist(brief, seed);
  return {
    explorationId: seed,
    typefaceOrder: ordered,
    shortlist: describeFonts(ordered),
    recentlyUsed: [...new Set(recent)].slice(0, 12),
    instruction:
      'Explore three distinct typographic voices. Consider the full catalog in this fresh order. Avoid reflexively repeating recently used pairs, unless the user wants continuity or their brief requires it. This is exploration, not a fixed font assignment or layout preset. Select the concept that best expresses the brief.',
  };
}
