import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contrastBand,
  recordContrast,
  unreadableSpan,
} from '../lib/text-contrast-sampling.ts';

test('a disappearing final word is caught even when the whole line average passes', () => {
  const band = contrastBand();
  for (let x = 0; x < 40; x++)
    for (let pixel = 0; pixel < 100; pixel++)
      recordContrast(band, x, x === 39, false);
  assert.ok(band.poor / band.samples < 0.1);
  assert.equal(unreadableSpan(band), true);
});

test('isolated fringe noise does not mark a readable line as a vanished word', () => {
  const band = contrastBand();
  for (let x = 0; x < 5; x++)
    for (let pixel = 0; pixel < 100; pixel++)
      recordContrast(band, x, pixel < 5, false);
  for (let pixel = 0; pixel < 10; pixel++) recordContrast(band, 6, true, false);
  assert.equal(unreadableSpan(band), false);
});
