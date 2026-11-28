import test from 'node:test';
import assert from 'node:assert/strict';
import { auditDesign } from '../lib/design-audit.ts';

const measure = (text, _layer, size) => ({
  width: text.length * size * 0.45,
  ascent: size * 0.75,
  descent: size * 0.2,
});
const field = {
  id: 'field',
  name: 'Quiet field',
  type: 'rect',
  role: 'decoration',
  x: 0.05,
  y: 0.1,
  width: 0.9,
  height: 0.13,
  color: '#ffffff',
  textFieldFor: ['title'],
  textInset: 0.02,
};
const title = {
  id: 'title',
  name: 'Title',
  type: 'text',
  role: 'title',
  x: 0.08,
  y: 0.12,
  width: 0.8,
  height: 0.24,
  fontSize: 0.09,
  minFontSize: 0.09,
  font: 'modern',
  weight: 700,
  color: '#111111',
  text: 'A good\ninvitation',
  lineHeight: 1.1,
};
const doc = {
  version: 1,
  background: '#cccccc',
  layers: [field, title],
  overrides: {},
};

test('text that fits its own box must also fit its declared quiet field', () => {
  const audit = auditDesign(doc, 'portrait', measure);
  assert.equal(audit.metrics[0].overflow, false);
  assert.ok(
    audit.critical.some((issue) => issue.includes('padded field field')),
  );
});

test('resizing the field with the text preserves the relationship in every ratio', () => {
  const fixed = structuredClone(doc);
  fixed.layers[0].height = 0.6;
  fixed.layers[0].y = 0.04;
  fixed.layers[1].y = 0.14;
  fixed.layers[1].height = 0.42;
  for (const format of [
    'portrait',
    'square',
    'landscape',
    'print',
    'story',
    'custom',
  ]) {
    fixed.customSize = { width: 1600, height: 900 };
    fixed.overrides[format] = fixed.layers;
    assert.ok(
      !auditDesign(fixed, format, measure).critical.some((issue) =>
        issue.includes('padded field field'),
      ),
      format,
    );
  }
});
