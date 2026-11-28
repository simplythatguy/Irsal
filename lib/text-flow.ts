import type { Layer } from './document.ts';

/** Suppress an inline fact separator when wrapping puts it at a line edge.
 * Canonical copy, authored list bullets and punctuation inside words stay intact.
 */
export function cleanWrappedSeparators(lines: string[], source: string) {
  const inline = new Set<number>();
  let offset = 0;
  for (const paragraph of source.split('\n')) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    words.forEach((word, index) => {
      if (index > 0 && index < words.length - 1 && /^[|•·]$/.test(word))
        inline.add(offset + index);
    });
    offset += words.length;
  }
  let cursor = 0;
  return lines.flatMap((line) => {
    const words = line.trim().split(/\s+/).filter(Boolean);
    const start = cursor;
    cursor += words.length;
    if (!words.length) return [line];
    let first = 0;
    let last = words.length;
    while (first < last && inline.has(start + first)) first++;
    while (last > first && inline.has(start + last - 1)) last--;
    // Preserve original whitespace unless an actual edge separator was removed.
    return first === 0 && last === words.length
      ? [line]
      : first === last
        ? []
        : [words.slice(first, last).join(' ')];
  });
}

/** Art-directed word boundaries, independent of the canonical editable copy. */
export function textFlow(
  layer: Pick<Layer, 'text' | 'lineBreaks' | 'textTransform'>,
  transform = true,
) {
  let text = layer.text ?? '';
  if (layer.lineBreaks !== undefined) {
    const words = text.trim().split(/\s+/).filter(Boolean);
    const breaks = new Set(layer.lineBreaks);
    text = words
      .map(
        (word, index) => (index ? (breaks.has(index) ? '\n' : ' ') : '') + word,
      )
      .join('');
  }
  return transform && layer.textTransform === 'uppercase'
    ? text.toUpperCase()
    : text;
}

export function textFlowIssues(layer: Pick<Layer, 'text' | 'lineBreaks'>) {
  const count = (layer.text ?? '').trim().split(/\s+/).filter(Boolean).length;
  const breaks = layer.lineBreaks ?? [];
  return breaks.some(
    (value, index) =>
      !Number.isInteger(value) ||
      value < 1 ||
      value >= count ||
      (index > 0 && value <= breaks[index - 1]),
  )
    ? [
        'Line breaks must be ascending word boundaries inside the existing copy.',
      ]
    : [];
}

/** An edited sentence must not inherit word positions from the old sentence. */
export function textEditPatch(
  layer: Pick<Layer, 'text' | 'lineBreaks'>,
  patch: Partial<Layer>,
): Partial<Layer> {
  return patch.text !== undefined &&
    patch.text !== layer.text &&
    layer.lineBreaks !== undefined &&
    patch.lineBreaks === undefined
    ? { ...patch, lineBreaks: undefined }
    : patch;
}
