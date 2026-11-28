type Size = { width: number; height: number };
type ImageFrame = Size & {
  x?: number;
  y?: number;
  fit?: 'cover' | 'contain';
  focalX?: number;
  focalY?: number;
  zoom?: number;
};

/** Shared image transform in canvas pixels. A crop never stretches the source. */
export function imagePlacement(frame: ImageFrame, canvas: Size, source: Size) {
  const width = frame.width * canvas.width;
  const height = frame.height * canvas.height;
  const contain = frame.fit === 'contain';
  const zoom = contain ? 1 : Math.max(1, Math.min(4, frame.zoom ?? 1));
  const scale =
    (contain ? Math.min : Math.max)(
      width / source.width,
      height / source.height,
    ) * zoom;
  const renderedWidth = source.width * scale;
  const renderedHeight = source.height * scale;
  const anchorX = contain
    ? 0.5
    : Math.max(0, Math.min(100, frame.focalX ?? 50)) / 100;
  const anchorY = contain
    ? 0.5
    : Math.max(0, Math.min(100, frame.focalY ?? 50)) / 100;
  const offsetX = (width - renderedWidth) * anchorX;
  const offsetY = (height - renderedHeight) * anchorY;
  const left = Math.max(0, -offsetX / renderedWidth);
  const top = Math.max(0, -offsetY / renderedHeight);
  const visibleWidth = Math.min(1, width / renderedWidth);
  const visibleHeight = Math.min(1, height / renderedHeight);
  return {
    x: (frame.x ?? 0) * canvas.width + offsetX,
    y: (frame.y ?? 0) * canvas.height + offsetY,
    width: renderedWidth,
    height: renderedHeight,
    scale,
    zoom,
    canPanX: !contain && renderedWidth - width > 1,
    canPanY: !contain && renderedHeight - height > 1,
    visibleFraction: visibleWidth * visibleHeight,
    effectiveSourceWidth: source.width * visibleWidth,
    effectiveSourceHeight: source.height * visibleHeight,
    crop: {
      left,
      top,
      right: left + visibleWidth,
      bottom: top + visibleHeight,
    },
  };
}
