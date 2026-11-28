import type { Layer } from './document.ts';

export type Guide = {
  axis: 'x' | 'y';
  value: number;
  from: number;
  to: number;
  kind: 'canvas' | 'element';
};
type Box = Pick<Layer, 'x' | 'y' | 'width' | 'height'>;

/** Rotation is in canvas pixels, not normalized units (which have unequal axes). */
export function visualBounds(
  layer: Box & { rotation?: number },
  aspect = 1,
): Box {
  const angle = ((layer.rotation ?? 0) * Math.PI) / 180;
  const width =
    Math.abs(layer.width * Math.cos(angle)) +
    Math.abs((layer.height / aspect) * Math.sin(angle));
  const height =
    Math.abs(layer.height * Math.cos(angle)) +
    Math.abs(layer.width * aspect * Math.sin(angle));
  return {
    x: layer.x + (layer.width - width) / 2,
    y: layer.y + (layer.height - height) / 2,
    width,
    height,
  };
}

export function snapPosition(
  layer: Layer,
  position: { x: number; y: number },
  others: Layer[],
  viewport: { width: number; height: number },
  enabled = true,
) {
  const candidate = visualBounds(
    { ...layer, ...position },
    viewport.width / viewport.height,
  );
  const guides: Guide[] = [];
  const result = { ...position, guides };
  for (const axis of ['x', 'y'] as const) {
    const extent = axis === 'x' ? 'width' : 'height';
    const cross = axis === 'x' ? 'y' : 'x';
    const crossExtent = axis === 'x' ? 'height' : 'width';
    const anchors = [
      candidate[axis],
      candidate[axis] + candidate[extent] / 2,
      candidate[axis] + candidate[extent],
    ];
    const targets = [0, 0.05, 0.5, 0.95, 1].map((value) => ({
      value,
      from: 0,
      to: 1,
      kind: 'canvas' as const,
    }));
    const elementTargets = others
      .filter((other) => other.id !== layer.id && !other.hidden)
      .flatMap((other) => {
        const b = visualBounds(other, viewport.width / viewport.height);
        return [b[axis], b[axis] + b[extent] / 2, b[axis] + b[extent]].map(
          (value) => ({
            value,
            from: Math.min(candidate[cross], b[cross]),
            to: Math.max(
              candidate[cross] + candidate[crossExtent],
              b[cross] + b[crossExtent],
            ),
            kind: 'element' as const,
          }),
        );
      });
    let closest: { delta: number; guide: Guide } | undefined;
    if (enabled)
      for (const target of [...targets, ...elementTargets])
        for (const anchor of anchors) {
          const delta = target.value - anchor;
          if (
            Math.abs(delta) <= 6 / viewport[extent] &&
            (!closest || Math.abs(delta) < Math.abs(closest.delta))
          )
            closest = { delta, guide: { axis, ...target } };
        }
    if (closest) {
      result[axis] += closest.delta;
      guides.push(closest.guide);
    }
    // A rotated frame stays on the paper, including its visible corners.
    const min = position[axis] - candidate[axis];
    const clamped = Math.max(
      min,
      Math.min(1 - candidate[extent] + min, result[axis]),
    );
    if (clamped !== result[axis])
      result.guides = result.guides.filter((g) => g.axis !== axis);
    result[axis] = clamped;
  }
  return result;
}

export function resizeBox(
  layer: Box,
  corner: string,
  dx: number,
  dy: number,
  preserveRatio = false,
): Box {
  const right = layer.x + layer.width,
    bottom = layer.y + layer.height;
  let width = Math.max(0.02, layer.width + (corner.includes('w') ? -dx : dx));
  let height = Math.max(0.02, layer.height + (corner.includes('n') ? -dy : dy));
  if (preserveRatio) {
    const ratio = layer.width / layer.height;
    if (Math.abs(dx / layer.width) > Math.abs(dy / layer.height))
      height = width / ratio;
    else width = height * ratio;
    const factor = Math.min(
      1,
      (corner.includes('w') ? right : 1 - layer.x) / width,
      (corner.includes('n') ? bottom : 1 - layer.y) / height,
    );
    width *= factor;
    height *= factor;
  } else {
    width = Math.min(width, corner.includes('w') ? right : 1 - layer.x);
    height = Math.min(height, corner.includes('n') ? bottom : 1 - layer.y);
  }
  return {
    x: corner.includes('w') ? right - width : layer.x,
    y: corner.includes('n') ? bottom - height : layer.y,
    width,
    height,
  };
}
