import type {
  Campaign,
  Format,
  Layer,
  PosterDocument,
  TextMeasurer,
} from './document.ts';
import { auditDesign } from './design-audit.ts';
import { assetSet, validateDesign } from './design-engine.ts';

const formats: Format[] = ['portrait', 'story', 'square', 'landscape', 'print'];
const quoted = String.raw`(?:"[^"\r\n]+"|“[^“”\r\n]+”|'[^'\r\n]+'|‘[^‘’\r\n]+’)`;
const replacement = new RegExp(
  `^(?:please\\s+)?(?:replace|change)\\s+(${quoted})\\s+(?:with|to)\\s+(${quoted})[.!]?$`,
  'i',
);
const target =
  '(title|headline|subtitle|subheading|organizer|date|time|venue|location|cta)';
const wording = new RegExp(
  `^(?:please\\s+)?(?:set|change|update)\\s+(?:the\\s+)?${target}\\s+(?:text\\s+)?to\\s+(${quoted})[.!]?$`,
  'i',
);
const color = new RegExp(
  `^(?:please\\s+)?(?:(?:set|change)\\s+(?:the\\s+)?${target}\\s+colou?r\\s+to|make\\s+(?:the\\s+)?${target})\\s+(#[a-f0-9]{6}|black|white)[.!]?$`,
  'i',
);

function matchesTarget(layer: Layer, name: string) {
  const canonical: Record<string, string> = {
    headline: 'title',
    subheading: 'subtitle',
    location: 'venue',
  };
  const id = canonical[name.toLowerCase()] ?? name.toLowerCase();
  return ['title', 'subtitle', 'organizer', 'cta'].includes(id)
    ? layer.role === id
    : layer.id.toLowerCase() === id;
}

/** A deliberately narrow grammar: never treat part of a compound prompt as the
 * whole request. Unrecognized language keeps the normal creative workflow. */
export function prepareDirectDesignEdit(campaign: Campaign, brief: string) {
  if (
    campaign.id === 'example' ||
    campaign.generation?.recovery ||
    campaign.attachments?.length
  )
    return null;
  const doc = campaign.document;
  const requested = doc.preparedFormats ?? [
    ...formats,
    ...(doc.customSize ? ['custom' as const] : []),
  ];
  // Newly created posters prepare only requested sizes; legacy posters still require every size.
  if (
    requested.some(
      (format) => format !== 'portrait' && !doc.overrides[format]?.length,
    )
  )
    return null;
  const text = doc.layers.filter((layer) => layer.type === 'text');
  let candidates: Layer[] = [];
  let patch: { text: string } | { color: string };
  const prompt = brief.trim();
  const replace = replacement.exec(prompt);
  const words = wording.exec(prompt);
  const tint = color.exec(prompt);
  if (replace) {
    const before = replace[1].slice(1, -1),
      after = replace[2].slice(1, -1);
    if (before === after || !after.trim()) return null;
    candidates = text.filter((layer) => layer.text?.includes(before));
    if (candidates.length !== 1) return null;
    const source = candidates[0].text!;
    const index = source.indexOf(before);
    if (source.indexOf(before, index + before.length) !== -1) return null;
    // A word replacement cannot accidentally edit a substring of a name or URL.
    if (
      /[\p{L}\p{N}]/u.test(source[index - 1] ?? '') ||
      /[\p{L}\p{N}]/u.test(source[index + before.length] ?? '')
    )
      return null;
    patch = {
      text:
        source.slice(0, index) + after + source.slice(index + before.length),
    };
  } else if (words) {
    candidates = text.filter((layer) => matchesTarget(layer, words[1]));
    patch = { text: words[2].slice(1, -1) };
  } else if (tint) {
    candidates = text.filter((layer) =>
      matchesTarget(layer, tint[1] ?? tint[2]),
    );
    const value = tint[3].toLowerCase();
    patch = {
      color:
        value === 'black'
          ? '#000000'
          : value === 'white'
            ? '#FFFFFF'
            : value.toUpperCase(),
    };
  } else return null;
  if (candidates.length !== 1) return null;
  const selected = candidates[0];
  const groups = [doc.layers, ...Object.values(doc.overrides)];
  if (
    groups.some((group) => {
      const layers = group?.filter((layer) => layer.id === selected.id) ?? [];
      return (
        layers.length !== 1 ||
        layers.some(
          (layer) =>
            layer.type !== 'text' ||
            layer.locked ||
            layer.hidden ||
            layer.gradient ||
            ('text' in patch && layer.text !== selected.text),
        )
      );
    })
  )
    return null;
  if ('text' in patch) {
    // Keep art-directed phrase breaks and line groupings. Larger rewrites need
    // the copywriter and layout model instead of silently resetting those breaks.
    const count = (value: string) => value.trim().split(/\s+/).length;
    if (
      !patch.text.trim() ||
      patch.text.length > 2500 ||
      patch.text === selected.text ||
      count(patch.text) !== count(selected.text ?? '')
    )
      return null;
  }
  const document = structuredClone(doc);
  for (const group of [document.layers, ...Object.values(document.overrides)])
    for (const layer of group ?? [])
      if (layer.id === selected.id) Object.assign(layer, patch);
  return {
    document,
    formats: requested,
    message:
      'text' in patch ? 'Updated the wording.' : 'Updated the text color.',
  };
}

export async function directDesignEdit(
  campaign: Campaign,
  brief: string,
  checks: {
    loadFonts: (doc: PosterDocument) => Promise<unknown>;
    measure: TextMeasurer;
    contrast: (doc: PosterDocument, format: Format) => Promise<string[]>;
  },
) {
  const edit = prepareDirectDesignEdit(campaign, brief);
  if (!edit) return null;
  try {
    validateDesign(edit.document, assetSet(campaign.document));
    await checks.loadFonts(edit.document);
    for (const format of edit.formats) {
      const after = auditDesign(edit.document, format, checks.measure);
      if (after.issues.length) return null;
      const before = auditDesign(campaign.document, format, checks.measure);
      if (
        after.metrics.some((metric) => {
          const previous = before.metrics.find((item) => item.id === metric.id);
          return (
            !previous ||
            metric.fontSize !== previous.fontSize ||
            metric.lines.length !== previous.lines.length
          );
        })
      )
        return null;
    }
    const contrast = await Promise.all(
      edit.formats.map((format) => checks.contrast(edit.document, format)),
    );
    return contrast.every((issues) => issues.length === 0) ? edit : null;
  } catch {
    // A missing font/image or failed diagnostic never grants local approval.
    return null;
  }
}
