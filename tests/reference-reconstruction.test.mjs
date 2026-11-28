import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assembleReferenceComposition,
  fixedReferenceArtwork,
} from '../lib/reference-reconstruction.ts';
import { fitTextFrames, auditDesign } from '../lib/design-audit.ts';
import { textLayout } from '../lib/document.ts';

test('real-font phrase fitting preserves the selected artwork and approved title line breaks', () => {
  const copy = [
    { id: 'title', role: 'title', text: 'YC BuildFest 2026' },
    { id: 'date', role: 'details', text: 'October 23–25' },
  ];
  const title = {
    font: 'modern',
    x: 0.05,
    y: 0.05,
    width: 0.9,
    height: 0.3,
    fontSize: 0.15,
    weight: 700,
    align: 'left',
    lineHeight: 1,
    color: '#ffffff',
    lineBreaks: [2],
  };
  const typography = {
    title,
    date: { ...title, y: 0.78, fontSize: 0.04, lineBreaks: [], height: 0.08 },
  };
  const composition = assembleReferenceComposition(
    copy,
    { typography },
    '/api/assets/artwork',
    '#ee4400',
  );
  const doc = {
    version: 1,
    ...composition,
    overrides: {},
    artDirection: {
      referenceBackground: true,
      artworkUrl: '/api/assets/artwork',
    },
  };
  const measure = (text, _layer, size) => ({
    width: text.length * size * 0.51,
    ascent: size * 0.75,
    descent: size * 0.15,
  });
  const fixed = fitTextFrames(doc, ['portrait'], measure);
  const result = fixed.layers.find((l) => l.id === 'title');
  assert.deepEqual(textLayout(result, 1080, 1350, measure).lines, [
    'YC BuildFest',
    '2026',
  ]);
  assert.deepEqual(fixed.layers[0], doc.layers[0]);
  assert.deepEqual(
    fixed.layers.filter((l) => l.type === 'text').map((l) => l.text),
    copy.map((c) => c.text),
  );
  assert.equal(fixed.layers.find((l) => l.id === 'date').y, 0.78);
  assert.deepEqual(fitTextFrames(fixed, ['portrait'], measure), fixed);
  assert.deepEqual(fixedReferenceArtwork(doc, 'portrait'), ['visual-0']);
  assert.deepEqual(fixedReferenceArtwork(doc, 'landscape'), []);
  const manuallyReframed = structuredClone(doc);
  manuallyReframed.layers[0].y = 0.1;
  assert.deepEqual(fixedReferenceArtwork(manuallyReframed, 'portrait'), []);
});

test('a real text pocket beside a short first headline line stays in place, while actual collisions move', () => {
  const measure = (text, _layer, size) => ({
    width: text.length * size * 0.5,
    ascent: size * 0.75,
    descent: size * 0.1,
  });
  const title = {
    id: 'title',
    name: 'Title',
    type: 'text',
    role: 'title',
    text: 'YC BuildFest 2026',
    lineBreaks: [1, 2],
    x: 0.05,
    y: 0.05,
    width: 0.9,
    height: 0.5,
    fontSize: 0.14,
    lineHeight: 1.1,
    color: '#000000',
  };
  const cta = {
    id: 'cta',
    name: 'Registration',
    type: 'text',
    role: 'cta',
    text: 'Register today',
    x: 0.57,
    y: 0.054,
    width: 0.38,
    height: 0.05,
    fontSize: 0.035,
    color: '#000000',
  };
  const doc = {
    version: 1,
    background: '#ffffff',
    layers: [title, cta],
    overrides: {},
  };
  const fitted = fitTextFrames(doc, ['portrait'], measure);
  assert.equal(fitted.layers[1].y, cta.y);
  assert.equal(
    auditDesign(fitted, 'portrait', measure).critical.some((issue) =>
      issue.includes('overlap'),
    ),
    false,
  );
  const overlapping = structuredClone(doc);
  overlapping.layers[1].x = 0.1;
  const corrected = fitTextFrames(overlapping, ['portrait'], measure);
  assert.ok(corrected.layers[1].y > 0.1);
  assert.equal(
    auditDesign(corrected, 'portrait', measure).critical.some((issue) =>
      issue.includes('overlap'),
    ),
    false,
  );
});
