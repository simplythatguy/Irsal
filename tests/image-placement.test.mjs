import test from 'node:test';
import assert from 'node:assert/strict';
import { imagePlacement } from '../lib/image-placement.ts';

const portrait = { width: 1080, height: 1350 };
const frame = { x: 0, y: 0, width: 1, height: 1, fit: 'cover' };
test('zoom is a source crop with natural proportions and reversible original framing', () => {
  const original = imagePlacement(frame, portrait, portrait);
  const zoomed = imagePlacement({ ...frame, zoom: 2 }, portrait, portrait);
  assert.deepEqual(original.crop, { left: 0, top: 0, right: 1, bottom: 1 });
  assert.deepEqual(zoomed.crop, {
    left: 0.25,
    top: 0.25,
    right: 0.75,
    bottom: 0.75,
  });
  assert.equal(zoomed.visibleFraction, 0.25);
  assert.equal(zoomed.width / zoomed.height, portrait.width / portrait.height);
  assert.equal(zoomed.canPanX, true);
  assert.equal(zoomed.canPanY, true);
  assert.equal(zoomed.effectiveSourceWidth, 540);
  assert.deepEqual(
    imagePlacement({ ...frame, zoom: 1 }, portrait, portrait),
    original,
  );
});
test('zoom opens both pan axes even when the source and frame have identical ratios', () => {
  const edge = imagePlacement(
    { ...frame, zoom: 2, focalX: 100, focalY: 0 },
    portrait,
    portrait,
  );
  assert.deepEqual(edge.crop, { left: 0.5, top: 0, right: 1, bottom: 0.5 });
  assert.equal(edge.x, -1080);
  assert.equal(edge.y, 0);
});
test('show full image ignores crop settings and preserves centered letterboxing', () => {
  const p = imagePlacement(
    { ...frame, fit: 'contain', zoom: 3, focalX: 0, focalY: 0 },
    { width: 1920, height: 1080 },
    portrait,
  );
  assert.equal(p.zoom, 1);
  assert.equal(p.x, 528);
  assert.equal(p.y, 0);
  assert.equal(p.width, 864);
  assert.equal(p.height, 1080);
  assert.equal(p.visibleFraction, 1);
  assert.equal(p.canPanX, false);
});
test('cropping preserves source proportions in every standard ratio and a wide custom frame', () => {
  const source = { width: 2528, height: 1696 };
  for (const [width, height] of [
    [1080, 1350],
    [1080, 1080],
    [1080, 1920],
    [1920, 1080],
    [2480, 3508],
    [5000, 200],
  ]) {
    const p = imagePlacement(
      { ...frame, zoom: 1.7, focalX: 25, focalY: 80 },
      { width, height },
      source,
    );
    assert.ok(
      Math.abs(p.width / p.height - source.width / source.height) < 1e-12,
    );
    assert.ok(p.crop.left >= 0 && p.crop.right <= 1);
    assert.ok(p.crop.top >= 0 && p.crop.bottom <= 1);
    assert.ok(p.width >= width && p.height >= height);
    assert.ok(Math.abs(p.scale - p.width / source.width) < 1e-12);
  }
});
