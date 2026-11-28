import test from 'node:test';
import assert from 'node:assert/strict';
import { imageCropMetrics } from '../lib/image-crop.ts';
const source = { width: 1080, height: 1350 };
const layer = {
  id: 'art',
  fit: 'cover',
  width: 1,
  height: 1,
  focalX: 50,
  focalY: 50,
};
test('same-ratio artwork cannot be moved by focal point changes', () => {
  const m = imageCropMetrics(layer, source, source);
  assert.equal(m.visibleFraction, 1);
  assert.equal(m.canPanX, false);
  assert.equal(m.canPanY, false);
  assert.deepEqual(
    imageCropMetrics({ ...layer, focalX: 0, focalY: 0 }, source, source).crop,
    m.crop,
  );
});
test('a thin photo stripe exposes its severe crop and the only meaningful pan axis', () => {
  const m = imageCropMetrics(
    { ...layer, height: 0.15 },
    { width: 1080, height: 1080 },
    source,
  );
  assert.equal(m.visibleFraction, 0.12);
  assert.equal(m.canPanX, false);
  assert.equal(m.canPanY, true);
  const top = imageCropMetrics(
    { ...layer, height: 0.15, focalY: 0 },
    { width: 1080, height: 1080 },
    source,
  );
  assert.equal(top.crop.top, 0);
  assert.equal(top.crop.bottom, 0.12);
});
test('contain retains the full asset with no focal-position travel', () => {
  const m = imageCropMetrics(
    { ...layer, fit: 'contain' },
    { width: 1920, height: 1080 },
    source,
  );
  assert.equal(m.visibleFraction, 1);
  assert.equal(m.canPanX, false);
  assert.equal(m.canPanY, false);
});
