import type { PosterDocument } from './document.ts';

// A date correction should not trigger another art direction or move unrelated elements.
// Geometry, styling, image lineage and element order must all be exactly unchanged.
export function isCopyOnlyEdit(before: PosterDocument, after: PosterDocument) {
  const stripCopy = (doc: PosterDocument) => ({
    ...doc,
    layers: doc.layers.map(({ text: _text, ...layer }) => layer),
    overrides: Object.fromEntries(
      Object.entries(doc.overrides).map(([format, layers]) => [
        format,
        layers?.map(({ text: _text, ...layer }) => layer),
      ]),
    ),
  });
  return JSON.stringify(stripCopy(before)) === JSON.stringify(stripCopy(after));
}
