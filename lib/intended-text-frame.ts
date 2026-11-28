import { textLayout, type Layer, type TextMeasurer } from './document.ts';
import { minimumFontSize } from './text-legibility.ts';
import type { Format } from './document.ts';

/** Experimental: respect an authored text frame before moving its neighbours. */
export function fitIntendedTextFrame(
  layer: Layer,
  canvas: { width: number; height: number },
  format: Format,
  measure: TextMeasurer,
): Layer {
  if (
    layer.type !== 'text' ||
    layer.locked ||
    layer.hidden ||
    !layer.text?.trim()
  )
    return { ...layer };
  const floor = minimumFontSize(layer, format, canvas);
  const intended = Math.max(floor, layer.fontSize ?? 0.04);
  // A modest correction for actual glyph metrics is preferable to swallowing
  // the photo or pushing the footer. Larger changes require recomposition.
  const minimum = Math.max(floor, intended * 0.8);
  const fitted = textLayout(
    { ...layer, fontSize: intended, minFontSize: minimum },
    canvas.width,
    canvas.height,
    measure,
  );
  return { ...layer, fontSize: fitted.fontSize, minFontSize: fitted.fontSize };
}
