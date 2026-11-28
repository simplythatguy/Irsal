import test from 'node:test';
import assert from 'node:assert/strict';
import {
  continuousBackgroundColor,
  matchNewReferenceBackground,
} from '../lib/reference-background.ts';
const raster = (paint) => {
  const size = 64,
    pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) pixels.set(paint(x, y), (y * size + x) * 4);
  return [pixels, size, size];
};

test('a convincing quiet field matches its actual image color without touching pixels', () => {
  const data = raster((x, y) =>
    x > 8 && x < 55 && y > 8 && y < 55 ? [70, 30, 15, 255] : [1, 52, 169, 255],
  );
  const before = data[0].slice();
  assert.equal(continuousBackgroundColor(...data, '#1036AA'), '#0134a9');
  assert.deepEqual(data[0], before);
});

test('busy edges, gradients, unrelated colors, transparency and negligible shifts are left alone', () => {
  for (const [paint, color] of [
    [
      (x, y) => ((x + y) % 2 ? [1, 52, 169, 255] : [90, 90, 230, 255]),
      '#1036AA',
    ],
    [(x, y) => [100 + x, 100 + y, 130, 255], '#808080'],
    [() => [245, 200, 100, 255], '#1036AA'],
    [() => [1, 52, 169, 0], '#1036AA'],
    [() => [254, 254, 254, 255], '#ffffff'],
  ])
    assert.equal(continuousBackgroundColor(...raster(paint), color), undefined);
});

test('existing ratios and non-reference designs never trigger background sampling', async () => {
  const existing = {
    background: '#FF4500',
    layers: [],
    overrides: { story: [] },
    artDirection: { referenceBackground: true },
  };
  assert.equal(await matchNewReferenceBackground(existing), existing);
  const native = { background: '#FF4500', layers: [], overrides: {} };
  assert.equal(await matchNewReferenceBackground(native), native);
});
