import {
  dimensions,
  type Campaign,
  type DesignCanvas,
  type PosterDocument,
} from './document.ts';
import { canvasesFor, selectCanvas, syncCanvases } from './canvases.ts';
import { eventFingerprint, reconcileEventContent } from './event-content.ts';
import { textEditPatch } from './text-flow.ts';

export type BoardRect = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};
export type Camera = { x: number; y: number; zoom: number };
export type BoardInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};
export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 2;
export function clampZoom(value: number) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
}

/** A stable horizontal workspace: adding a poster never moves existing posters. */
export function layoutCanvases(canvases: DesignCanvas[]): BoardRect[] {
  let x = 0;
  return canvases.map((canvas) => {
    const size = dimensions(canvas.document, canvas.format);
    const scale = Math.min(560 / size.height, 900 / size.width);
    const rect = {
      id: canvas.id,
      x,
      y: 0,
      width: size.width * scale,
      height: size.height * scale,
    };
    x += rect.width + 100;
    return rect;
  });
}

export function fitCamera(
  rects: BoardRect[],
  width: number,
  height: number,
  insets: BoardInsets = { top: 60, right: 24, bottom: 60, left: 24 },
): Camera {
  if (!rects.length || width <= 0 || height <= 0)
    return { x: 0, y: 0, zoom: 1 };
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  const availableWidth = Math.max(0, width - insets.left - insets.right);
  const availableHeight = Math.max(0, height - insets.top - insets.bottom);
  // Fit can go below the manual zoom floor: even a twelve-poster row must fit.
  const zoom = Math.max(
    Number.EPSILON,
    Math.min(
      1,
      availableWidth / (right - left),
      availableHeight / (bottom - top),
    ),
  );
  return {
    x: insets.left + (availableWidth - (right + left) * zoom) / 2,
    y: insets.top + (availableHeight - (bottom + top) * zoom) / 2,
    zoom,
  };
}

export function zoomCamera(
  camera: Camera,
  zoom: number,
  point: { x: number; y: number },
): Camera {
  const next = clampZoom(zoom);
  const ratio = next / camera.zoom;
  return {
    x: point.x - (point.x - camera.x) * ratio,
    y: point.y - (point.y - camera.y) * ratio,
    zoom: next,
  };
}

export function canvasId(campaign: Campaign) {
  return campaign.activeCanvasId ?? campaign.canvases?.[0]?.id ?? 'main';
}

/** Schema parsing can reorder object keys; JSON key order is not an edit. */
function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object')
    return false;
  if (Array.isArray(left) || Array.isArray(right))
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameValue(value, right[index]))
    );
  const a = left as Record<string, unknown>,
    b = right as Record<string, unknown>;
  const keys = Object.keys(a).filter((key) => a[key] !== undefined);
  return (
    keys.length ===
      Object.keys(b).filter((key) => b[key] !== undefined).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
  );
}

export function canvasUnchanged(source: Campaign, current: Campaign) {
  if (
    source.id !== current.id ||
    eventFingerprint(source) !== eventFingerprint(current)
  )
    return false;
  const canvases = canvasesFor(current);
  if (
    current.activeCanvasId &&
    !canvases.some((canvas) => canvas.id === current.activeCanvasId)
  )
    return false;
  const target = canvases.find((canvas) => canvas.id === canvasId(source));
  return (
    !!target &&
    target.format === (source.canvasFormat ?? 'portrait') &&
    sameValue(target.document, source.document)
  );
}

/** Apply to the captured poster, preserving selection, other posters and newer chat drafts. */
export function updateCanvasDocument(
  campaign: Campaign,
  id: string,
  document: PosterDocument,
): Campaign {
  const canvases = canvasesFor(campaign);
  if (!canvases.some((canvas) => canvas.id === id)) return campaign;
  return syncCanvases({
    ...campaign,
    canvases: canvases.map((canvas) =>
      canvas.id === id ? { ...canvas, document } : canvas,
    ),
    ...(canvasId(campaign) === id ? { document } : {}),
  });
}

export function applyCanvasResult(
  current: Campaign,
  source: Campaign,
  update: (value: Campaign) => Campaign,
) {
  const activeId = canvasId(current);
  const target = selectCanvas(current, canvasId(source));
  const next = syncCanvases(
    syncLinkedCanvasText(target, reconcileEventContent(target, update(target))),
  );
  return selectCanvas(next, activeId);
}

/** An edit made during generation wins. Retain the arriving work beside it. */
export function appendCanvasResult(
  current: Campaign,
  source: Campaign,
  document: PosterDocument,
  name: string,
  id = crypto.randomUUID(),
): Campaign {
  const canvases = canvasesFor(current);
  if (canvases.length >= 12)
    throw new Error('You can keep up to 12 designs in this workspace.');
  return {
    ...current,
    canvases: [
      ...canvases,
      {
        id,
        name: name.slice(0, 100),
        format: source.canvasFormat ?? 'portrait',
        document: structuredClone(document),
        generation: source.generation,
      },
    ],
  };
}

/** Linked sizes share wording, while independent posters, locks and format geometry stay intact. */
export function syncLinkedCanvasText(
  previous: Campaign,
  next: Campaign,
): Campaign {
  if (
    previous.id !== next.id ||
    !next.canvases?.some((canvas) => canvas.sourceCanvasId)
  )
    return next;
  const before = canvasesFor(previous),
    after = canvasesFor(next);
  const family = (id: string) => {
    const visited = new Set<string>();
    while (!visited.has(id)) {
      visited.add(id);
      const parent = after.find((canvas) => canvas.id === id)?.sourceCanvasId;
      if (!parent) return id;
      id = parent;
    }
    // Imported cycles are isolated rather than linked to arbitrary posters.
    return '';
  };
  let result = next;
  for (const canvas of after) {
    const original = before.find((item) => item.id === canvas.id);
    if (!original || original.document === canvas.document) continue;
    const root = family(canvas.id);
    if (!root) continue;
    const changes = new Map<string, { before: string; after: string }>();
    const groups = [
      canvas.format,
      'portrait',
      ...Object.keys(canvas.document.overrides),
    ] as (keyof typeof canvas.document.overrides)[];
    for (const format of groups) {
      const oldLayers =
        original.document.overrides[format] ?? original.document.layers;
      for (const layer of canvas.document.overrides[format] ??
        canvas.document.layers) {
        const old = oldLayers.find((item) => item.id === layer.id);
        if (
          old?.type === 'text' &&
          layer.type === 'text' &&
          old.text !== layer.text &&
          !changes.has(layer.id)
        )
          changes.set(layer.id, {
            before: old.text ?? '',
            after: layer.text ?? '',
          });
      }
    }
    if (!changes.size) continue;
    for (const sibling of canvasesFor(result)) {
      if (sibling.id === canvas.id || family(sibling.id) !== root) continue;
      let changed = false;
      const patch = (layers: PosterDocument['layers']) =>
        layers.map((layer) => {
          const wording = changes.get(layer.id);
          if (
            layer.type !== 'text' ||
            layer.locked ||
            !wording ||
            (layer.text ?? '') !== wording.before
          )
            return layer;
          changed = true;
          return { ...layer, ...textEditPatch(layer, { text: wording.after }) };
        });
      const document = {
        ...sibling.document,
        layers: patch(sibling.document.layers),
        overrides: Object.fromEntries(
          Object.entries(sibling.document.overrides).map(([format, layers]) => [
            format,
            layers ? patch(layers) : layers,
          ]),
        ),
      };
      if (changed) result = updateCanvasDocument(result, sibling.id, document);
    }
  }
  return result;
}
