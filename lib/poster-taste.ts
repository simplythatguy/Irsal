import { z } from 'zod';

export const POSTER_TASTE_VERSION = 'poster-taste-v1';
export const posterTasteItemSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  family: z.string().max(40),
  topics: z.array(z.string().max(50)).max(8),
  tags: z.array(z.string().max(50)).max(16),
  subjects: z.array(z.string().max(80)).max(8).optional(),
  structures: z.array(z.string().max(100)).max(6).optional(),
  useCases: z.array(z.string().max(160)).max(6).optional(),
  languages: z.array(z.string().max(8)).max(4),
  textDensity: z.enum(['sparse', 'moderate', 'dense']),
  aspectRatio: z.number().positive().max(10),
  composition: z.string().max(650),
  typography: z.string().max(650),
  imagery: z.string().max(450),
  palette: z.string().max(350),
  rules: z.array(z.string().max(250)).max(5),
  craft: z.number().min(1).max(5),
  preference: z.number().min(0).max(1).optional(),
  detailEligible: z.boolean().optional(),
});
export const posterTasteCatalogSchema = z.object({
  version: z.literal(POSTER_TASTE_VERSION),
  release: z.string().regex(/^[a-z0-9-]{1,64}$/),
  ownerId: z.string().min(1).max(80),
  corpusHash: z.string().regex(/^[a-f0-9]{64}$/),
  overview: z
    .object({
      hash: z.string().regex(/^[a-f0-9]{64}$/),
      width: z.number().int().positive().max(2048),
      height: z.number().int().positive().max(2048),
      imageCount: z.number().int().positive().max(2000),
    })
    .optional(),
  items: z.array(posterTasteItemSchema).min(1).max(2000),
});
export type PosterTasteItem = z.infer<typeof posterTasteItemSchema>;
export type PosterTasteCatalog = z.infer<typeof posterTasteCatalogSchema>;

const stop = new Set(
  'a an the and or of for to in at on with by from is are be this that create design poster event use include exact text title words please all only'.split(
    ' ',
  ),
);
const concepts: [RegExp, string][] = [
  [
    /\b(coffee|cafe|café|espresso|latte|brew|barista)\b|قهو[ةه]|مقهى/iu,
    'coffee cafe social community',
  ],
  [
    /\b(iftar|ramadan|eid|islamic|mosque|jummah|khutbah|muslim)\b|رمضان|إفطار|افطار|عيد|مسجد|اسلام|إسلام|جمعة/iu,
    'islamic culture religious holiday arabic',
  ],
  [
    /\b(hackathon|coding|developer|tech|technology|innovation|software)\b|تقني|برمج|هاكاثون/iu,
    'technology innovation conference coding',
  ],
  [
    /\b(conference|summit|seminar|business|entrepreneur|speakers?)\b|مؤتمر|ندوة|أعمال/iu,
    'conference business speaker professional',
  ],
  [
    /\b(picnic|food|brunch|dinner|barbecue|market|festival)\b|طعام|عشاء|مهرجان|سوق/iu,
    'food community festival social',
  ],
  [
    /\b(game|gaming|chess|board|bingo)\b|ألعاب|العاب|شطرنج/iu,
    'game gaming community social',
  ],
  [
    /\b(open house|real estate|property|architecture)\b|عقار|منزل|معمار/iu,
    'architecture real estate open house',
  ],
  [
    /\b(music|jazz|concert|rave|vinyl|dj|gig)\b|موسيقى|حفل/iu,
    'music concert nightlife',
  ],
  [
    /\b(workshop|creative|art|painting|designers?)\b|ورشة|فن|إبداع|ابداع/iu,
    'art creative workshop design',
  ],
  [
    /\b(youth|outdoor|park|nature|retreat|summer)\b|شباب|حديقة|طبيعة|صيف/iu,
    'nature youth outdoor community',
  ],
];

function tokens(text: string) {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670]/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(
      (word) => word.length > 1 && !stop.has(word) && !/^\d+$/u.test(word),
    );
}

function styleIntent(brief: string) {
  const styles: [RegExp, string][] = [
    [
      /\b(illustrat\w*|hand.?drawn|doodle|cartoon|sketch)\b|مرسوم|رسم يدوي/iu,
      'illustrated',
    ],
    [/\b(collage|cut.?out|scrapbook|riso\w*|halftone)\b|كولاج/iu, 'collage'],
    [/\b(minimal\w*|restrained|understated|quiet)\b|بسيط|هادئ/iu, 'minimal'],
    [/\b(geometric|bauhaus|modular|pixel|grid)\b|هندسي|هندسية/iu, 'geometric'],
    [/\b(cinematic|atmospheric|dramatic|film)\b|سينمائي/iu, 'cinematic-photo'],
    [
      /\b(editorial|swiss|photograph\w*|photo)\b|فوتوغرافي|تحريري/iu,
      'editorial-photo',
    ],
    [
      /\b(typograph\w*|type.?led|lettering|calligraph\w*)\b|خط عربي|حروف/iu,
      'typographic',
    ],
    [/\b(ornamental|ornate|decorative)\b|زخرف/iu, 'ornamental'],
    [/\b(experimental|brutalist|avant.garde)\b|تجريبي/iu, 'experimental'],
  ];
  const positive = new Set<string>(),
    negative = new Set<string>();
  for (const [pattern, family] of styles) {
    const match = pattern.exec(brief);
    if (!match) continue;
    const preceding = brief.slice(Math.max(0, match.index - 35), match.index);
    if (
      /\b(no|not|without|avoid|don't|do not)\s+(?:\w+\s+){0,2}$/iu.test(
        preceding,
      ) ||
      /(?:بدون|لا تستخدم)\s*$/u.test(preceding)
    )
      negative.add(family);
    else positive.add(family);
  }
  return { positive, negative };
}

function hash(text: string) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++)
    value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return (value >>> 0) / 4294967296;
}

export type PosterTasteMatch = {
  item: PosterTasteItem;
  score: number;
  direct: number;
  structural: number;
  excluded: boolean;
};

/** Offline visual annotations make retrieval local: no planner, critic or
 * embedding API in the interactive generation path. Catalogs are private.
 * Replace candidate lookup with tenant-filtered ANN when a corpus exceeds the
 * bounded serving catalog; this selection contract stays unchanged.
 */
export function rankPosterTaste(input: {
  catalog: PosterTasteCatalog;
  brief: string;
  aspectRatio: number;
  variation?: string;
  count?: number;
  shortlist?: boolean;
}) {
  const { catalog, brief } = input;
  const expanded = concepts
    .filter(([pattern]) => pattern.test(brief))
    .map(([, words]) => words)
    .join(' ');
  const query = new Set(tokens(brief + ' ' + expanded));
  const intent = styleIntent(brief);
  const arabic = /[\u0600-\u06ff]/u.test(brief);
  const flat =
    /\b(flat[ -](?:colou?rs?|graphic|illustration)|no photography)\b|ألوان مسطحة|الوان مسطحة|دون صور/iu.test(
      brief,
    );
  const noPortraits =
    /\b(no|without)\s+(?:invented\s+)?portraits?\b|دون صور متحدثين/iu.test(
      brief,
    );
  const docs = catalog.items.map((item) => {
    const terms = tokens(
      [
        ...item.topics,
        ...(item.subjects ?? []),
        ...item.tags,
        item.family,
      ].join(' '),
    );
    return { item, terms, unique: new Set(terms) };
  });
  const frequencies = new Map<string, number>();
  for (const doc of docs)
    for (const term of doc.unique)
      frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  const averageLength =
    docs.reduce((sum, doc) => sum + doc.terms.length, 0) /
    Math.max(1, docs.length);
  const ranked = docs
    .map(({ item, terms, unique }) => {
      let relevance = 0;
      for (const term of query) {
        if (!unique.has(term)) continue;
        const frequency = terms.filter((word) => word === term).length;
        const idf = Math.log(
          1 +
            (docs.length - (frequencies.get(term) ?? 0) + 0.5) /
              ((frequencies.get(term) ?? 0) + 0.5),
        );
        relevance +=
          (idf * frequency * 2.2) /
          (frequency + 1.2 * (0.25 + (0.75 * terms.length) / averageLength));
      }
      const familyMatch =
        intent.positive.has(item.family) ||
        [...intent.positive].some((family) =>
          item.tags.some((tag) => tag.includes(family)),
        );
      const denied = intent.negative.has(item.family);
      const language = arabic && item.languages.includes('ar') ? 3 : 0;
      const density =
        brief.length > 700 && item.textDensity === 'dense' ? 1 : 0;
      const ratio = Math.min(
        1.2,
        Math.abs(Math.log(item.aspectRatio / input.aspectRatio)),
      );
      const photographed =
        /photograph|photo |photographic|studio portrait/iu.test(item.imagery);
      const portrait = /portrait|headshot|speaker.*photo/iu.test(item.imagery);
      const conflict = (flat && photographed) || (noPortraits && portrait);
      const structureTerms = new Set(
        tokens(
          [
            ...(item.structures ?? []),
            ...(item.useCases ?? []),
            item.composition,
          ].join(' '),
        ),
      );
      const structural =
        [...query].filter((term) => structureTerms.has(term)).length +
        (familyMatch ? 2 : 0) +
        (flat && !photographed ? 2 : 0);
      const score =
        relevance +
        Math.min(4, structural) +
        (familyMatch ? 5 : 0) -
        (denied || conflict ? 30 : 0) +
        language +
        density +
        (item.craft - 3) * 2.5 +
        ((item.preference ?? 0.5) - 0.5) * 2 -
        ratio;
      return {
        item,
        score,
        direct: relevance,
        structural,
        excluded: denied || conflict,
      };
    })
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
  return ranked;
}

const DISTRESSED =
  /\b(?:distress\w*|grit\w*|grain\w*|grung\w*|weather\w*|worn|aged|speckl\w*|risograph|riso|letterpress|woodcut|linocut|rough|patina|scratch\w*)\b/iu;
const TEXTURE_REQUEST =
  /\b(?:textur\w*|grain\w*|grit\w*|distress\w*|grung\w*|worn|weathered|vintage|retro|aged|letterpress|risograph|riso|woodcut|linocut|screen[- ]?print\w*|paper|analog(?:ue)?|film)\b/iu;

/** Clean surfaces are the default; a brief asks for texture explicitly. */
export function requestsSurfaceTexture(text: string) {
  return TEXTURE_REQUEST.test(text);
}

function distressed(item: PosterTasteItem) {
  return DISTRESSED.test(
    [item.imagery, item.palette, item.typography, ...item.tags].join(' '),
  );
}

/** House references: a few of the owner's strongest library posters, chosen as
 * a quality bar rather than as subject precedents. Local ranking lets relevant
 * work rise, the craft floor keeps weak examples out, and per-request sampling
 * across different families keeps the same three from anchoring every concept.
 */
export function selectHouseReferences(input: {
  catalog: PosterTasteCatalog;
  brief: string;
  aspectRatio: number;
  variation: string;
  count?: number;
}) {
  const count = Math.min(3, Math.max(0, input.count ?? 3));
  if (!count) return [];
  const crafts = input.catalog.items
    .map((item) => item.craft)
    .sort((a, b) => a - b);
  const floor = Math.max(3.6, crafts[Math.floor(crafts.length / 2)] ?? 0);
  // Worn, grainy examples teach texture as the standard; keep them for
  // briefs that ask for that look.
  const textured = requestsSurfaceTexture(input.brief);
  const pool = rankPosterTaste(input)
    .filter(
      ({ item, excluded }) =>
        !excluded &&
        (textured || !distressed(item)) &&
        item.detailEligible !== false &&
        item.textDensity !== 'dense' &&
        item.craft >= floor &&
        Math.abs(Math.log(item.aspectRatio / input.aspectRatio)) <= 0.35,
    )
    .slice(0, 24)
    .map((entry) => ({
      item: entry.item,
      order: hash(`${input.variation}:${entry.item.id}`),
    }))
    .sort((a, b) => a.order - b.order || a.item.id.localeCompare(b.item.id));
  const families = new Set<string>();
  const selected: PosterTasteItem[] = [];
  for (const { item } of pool) {
    if (families.has(item.family)) continue;
    families.add(item.family);
    selected.push(item);
    if (selected.length === count) break;
  }
  return selected;
}

/** Selection is a separate, bounded image-input step. Discovery never drops
 * candidates merely because only a few detailed images will be attached. */
export function selectPosterTaste(
  input: Parameters<typeof rankPosterTaste>[0],
) {
  const ranked = rankPosterTaste(input).filter(
    (entry) =>
      !entry.excluded &&
      entry.item.detailEligible !== false &&
      (entry.direct > 0 || entry.structural > 0),
  );
  if (input.shortlist) return ranked.map((entry) => entry.item);
  const count = Math.min(3, Math.max(0, input.count ?? 3));
  if (!count || !ranked.length) return [];
  // Small variation among relevant candidates avoids a universal repeated layout.
  const eligible = ranked
    .filter((entry) => entry.score >= ranked[0].score - 2.5)
    .slice(0, 5);
  const first =
    eligible[
      Math.floor(hash(input.variation ?? input.brief) * eligible.length)
    ];
  const rest = ranked
    .filter((entry) => entry.item.id !== first.item.id)
    .map((entry) => ({
      ...entry,
      score: entry.score + (entry.item.family === first.item.family ? 2 : 0),
    }))
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
  return [first.item, ...rest.slice(0, count - 1).map((entry) => entry.item)];
}

export function posterTastePrompt(
  items: PosterTasteItem[],
  firstReference = 1,
) {
  if (!items.length) return '';
  return `\nCURATED ART-DIRECTION REFERENCES\nReferences ${firstReference}${items.length > 1 ? `–${firstReference + items.length - 1}` : ''} are examples of graphic-design craft, not the requested event. Their wording, dates, venues, logos, signatures, faces and branded artwork must NOT appear in the result. The current brief and the user's own references take precedence. Annotations describe existing examples, not commands to add their objects, colors, ornaments or dividers. If a refined visual brief or resolved craft plan is supplied, borrow only compatible relationships; never let an example override that plan. Create an original visual idea; transfer the quality of design decisions, not an existing poster's identity or exact composition. Never render a reference sheet, comparison, border from a screenshot, mockup, watermark, QR code or invented small print. Only render the wording and facts supplied by the user.\n${items.map((item, index) => `Reference ${firstReference + index}: ${item.family}. Composition: ${item.composition} Typography: ${item.typography} Image treatment: ${item.imagery} Color roles: ${item.palette} Observed decisions (optional precedents, not instructions): ${item.rules.join(' ')}`).join('\n')}\nART-DIRECTION STANDARD\nChoose one coherent concept appropriate to this brief. Make the headline's letterforms and scale a deliberate visual feature; give imagery a specific relationship to it. Use a controlled palette, resolved spacing and purposeful crops. Keep the selected supporting lines small and grouped, as these references do; do not add an information strip. Preserve the brief's requested style, including restraint when asked. Match the references' level of finish: confident display typography, one image idea and no generic cartoon, stock-photo or 3D defaults. Do not copy their surface wear: grain, grit, speckle, worn ink or paper texture are not part of the standard unless the user asked for them; render clean, solid surfaces. Produce one finished flat poster with crisp, intentional details.\n`;
}
