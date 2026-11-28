import type { DesignCanvas } from './document.ts';

export type ImagePoint = { x: number; y: number };
export type ImageComment = {
  id: string;
  canvasId: string;
  sourceKey: string;
  point: ImagePoint;
  points?: ImagePoint[];
  text: string;
};
export const MAX_IMAGE_COMMENTS = 6;

/** Positions are normalized against the captured poster, independent of camera zoom. */
export function normalizedPoint(
  x: number,
  y: number,
  box: { left: number; top: number; width: number; height: number },
): ImagePoint {
  return {
    x: Math.max(0, Math.min(1, (x - box.left) / Math.max(1, box.width))),
    y: Math.max(0, Math.min(1, (y - box.top) / Math.max(1, box.height))),
  };
}
export function regionBounds(points: ImagePoint[]) {
  const x = Math.min(...points.map((point) => point.x));
  const y = Math.min(...points.map((point) => point.y));
  return {
    x,
    y,
    width: Math.max(...points.map((point) => point.x)) - x,
    height: Math.max(...points.map((point) => point.y)) - y,
  };
}
export function canvasImageKey(
  canvas: Pick<DesignCanvas, 'document' | 'format'>,
) {
  // Parsing/saving may reorder object keys without changing the poster.
  const text = JSON.stringify(
    [canvas.format, canvas.document],
    (_key, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, value[key]]),
          )
        : value,
  );
  let hash = 2166136261;
  for (const char of text)
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16) + '-' + text.length;
}
export function commentsForCanvas(
  comments: ImageComment[] | undefined,
  canvas: DesignCanvas,
) {
  const sourceKey = canvasImageKey(canvas);
  return (comments ?? []).filter(
    (comment) =>
      comment.canvasId === canvas.id && comment.sourceKey === sourceKey,
  );
}
export function commentInstructions(brief: string, comments: ImageComment[]) {
  return [
    brief.trim(),
    ...comments.map(
      (comment, i) =>
        `Comment ${i + 1}: ${comment.text || 'Use the selected area for the requested change.'}`,
    ),
  ]
    .filter(Boolean)
    .join('\n\n');
}
export function canSendImageRequest(brief: string, comments: ImageComment[]) {
  return (
    (!!brief.trim() || comments.some((comment) => !!comment.text.trim())) &&
    commentInstructions(brief, comments).length <= 10000
  );
}
