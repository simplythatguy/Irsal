import type { Layer } from './document.ts';
import { imagePlacement } from './image-placement.ts';

/** Exact cover/contain geometry used by the SVG renderer, in source coordinates. */
export function imageCropMetrics(
  layer: Layer,
  canvas: { width: number; height: number },
  source: { width: number; height: number },
) {
  const placement = imagePlacement(layer, canvas, source);
  return {
    id: layer.id,
    sourceWidth: source.width,
    sourceHeight: source.height,
    visibleFraction: placement.visibleFraction,
    frameFraction: layer.width * layer.height,
    canPanX: placement.canPanX,
    canPanY: placement.canPanY,
    zoom: placement.zoom,
    effectiveSourceWidth: placement.effectiveSourceWidth,
    effectiveSourceHeight: placement.effectiveSourceHeight,
    crop: placement.crop,
  };
}
