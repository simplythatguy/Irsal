import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryWidth, minimumFontSize } from '../lib/text-legibility.ts';
import { fitTextFrames } from '../lib/design-audit.ts';
import { layersForFormat } from '../lib/document.ts';
test('custom 16:9 and preset landscape use identical readable type floors', () => {
  const layer = {
    id: 'date',
    type: 'text',
    role: 'details',
    text: 'November 12, 2026',
    x: 0.05,
    y: 0.6,
    width: 0.45,
    height: 0.1,
    fontSize: 0.02,
    color: '#ffffff',
  };
  const size = { width: 1600, height: 900 };
  assert.equal(deliveryWidth('custom', size), deliveryWidth('landscape'));
  assert.equal(
    minimumFontSize(layer, 'custom', size),
    minimumFontSize(layer, 'landscape'),
  );
  const doc = {
    version: 1,
    background: '#111111',
    layers: [layer],
    overrides: { custom: [{ ...layer }] },
    customSize: size,
  };
  const measure = (text, _style, fs) => ({
    width: text.length * fs * 0.5,
    ascent: fs * 0.8,
    descent: fs * 0.2,
  });
  const result = fitTextFrames(doc, ['custom'], measure);
  assert.equal(layersForFormat(result, 'custom')[0].fontSize, 0.02);
  assert.equal(deliveryWidth('custom', { width: 1080, height: 1350 }), 360);
  assert.equal(deliveryWidth('custom', { width: 1080, height: 1080 }), 360);
  assert.equal(deliveryWidth('custom', { width: 1200, height: 900 }), 480);
  assert.equal(
    minimumFontSize({ ...layer, text: 'ورشة عمل' }, 'custom', size),
    13 / 640,
  );
});
