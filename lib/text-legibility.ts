import type { Format, Layer } from './document.ts';

export function deliveryWidth(
  format: Format,
  size?: { width: number; height: number },
) {
  // Custom wide screens must use the same reading rules as preset landscapes.
  // The portrait minimum otherwise expands body text after generation.
  if (format === 'custom' && size)
    return Math.min(
      640,
      Math.round(360 * Math.max(1, size.width / size.height)),
    );
  return format === 'landscape' ? 640 : format === 'print' ? 480 : 360;
}

export function minimumTextPixels(text: string, decoration: boolean) {
  if (decoration) return 9;
  return /\p{Script=Arabic}/u.test(text) ? 13 : 12;
}

export function minimumFontSize(
  layer: Layer,
  format: Format,
  size?: { width: number; height: number },
) {
  return layer.role === 'title'
    ? 0.045
    : minimumTextPixels(layer.text ?? '', layer.role === 'decoration') /
        deliveryWidth(format, size);
}
