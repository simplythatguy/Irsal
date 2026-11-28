import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dimensions,
  editLayer,
  layersForFormat,
  resolveTextAttachments,
  textLayout,
  duplicateLayerGroup,
  withoutLayers,
  visibleLayers,
} from '../lib/document.ts';
import { assembleReferenceComposition } from '../lib/reference-reconstruction.ts';
import { documentSchema } from '../lib/validation.ts';
import { fitTextFrames } from '../lib/design-audit.ts';
import { applyEdit } from '../lib/design-engine.ts';

// Deliberately different cap height/descender metrics catch em-box alignment.
const measure = (text, layer, size) => ({
  width: [...text].length * size * (layer.font === 'editorial' ? 0.56 : 0.48),
  ascent: size * 0.71,
  descent: /[gpqy]/.test(text) ? size * 0.19 : 0,
});

test('a first-line arrow cannot repeatedly squeeze the longer registration URL below its readable width', () => {
  const doc = {
    version: 1,
    background: '#ffffff',
    overrides: {},
    ...assembleReferenceComposition(
      [
        { id: 'title', role: 'title', text: 'YC BuildFest 2026' },
        {
          id: 'cta',
          role: 'cta',
          text: 'Register free at register.buildfestyc.example',
        },
      ],
      {
        typography: {
          title: { ...style, y: 0.1 },
          cta: {
            ...style,
            x: 0.5,
            y: 0.85,
            width: 0.46,
            height: 0.1,
            fontSize: 1 / 30,
            lineBreaks: [3],
          },
        },
        annotations: [
          {
            textId: 'cta',
            kind: 'icon',
            icon: 'arrow',
            side: 'right',
            scale: 1.25,
            gap: 0.45,
            color: '#111111',
          },
        ],
      },
      '/api/assets/919126de-c605-4265-8bf8-685df91eaefe',
      '#ffffff',
    ),
  };
  let fitted = doc;
  for (let pass = 0; pass < 3; pass++) {
    fitted = fitTextFrames(fitted, ['portrait'], measure);
    const cta = fitted.layers.find((layer) => layer.id === 'cta');
    const icon = fitted.layers.find(
      (layer) => layer.attachment?.textId === 'cta',
    );
    const layout = textLayout(cta, 1080, 1350, measure);
    assert.equal(
      layout.overflow,
      false,
      'readable URL must fit on every review pass: ' +
        JSON.stringify({ cta, layout }),
    );
    assert.deepEqual(layout.lines, [
      'Register free at',
      'register.buildfestyc.example',
    ]);
    assert.ok(cta.fontSize >= 1 / 30, 'do not shrink the caption to make room');
    assert.ok(
      icon.x + icon.width <= 0.96,
      'arrow remains inside the page margin',
    );
  }
});
const copy = [
  { id: 'title', role: 'title', text: 'Build something people want.' },
];
const style = {
  x: 0.18,
  y: 0.28,
  width: 0.62,
  height: 0.3,
  font: 'modern',
  fontSize: 0.055,
  color: '#111111',
  lineHeight: 1.2,
  lineBreaks: [2],
  weight: 600,
  align: 'left',
};
const fixture = () => ({
  version: 1,
  ...assembleReferenceComposition(
    copy,
    {
      typography: { title: style },
      annotations: [
        { textId: 'title', kind: 'icon', icon: 'calendar', color: '#111111' },
        {
          textId: 'title',
          kind: 'highlight',
          color: '#ffff00',
          paddingX: 0.2,
          paddingY: 0.15,
        },
      ],
    },
    '/api/assets/919126de-c605-4265-8bf8-685df91eaefe',
    '#ffffff',
  ),
  overrides: {},
});

function checkAlignment(doc, format) {
  const { width: w, height: h } = dimensions(doc, format);
  const layers = layersForFormat(doc, format, measure);
  const text = layers.find((l) => l.id === 'title');
  const icon = layers.find((l) => l.attachment?.kind === 'icon');
  const marker = layers.find((l) => l.attachment?.kind === 'highlight');
  const layout = textLayout(text, w, h, measure),
    fs = layout.fontSize * w;
  const first = measure(layout.lines[0], text, fs);
  const center =
    text.y * h + layout.ascent + (first.descent - first.ascent) / 2;
  assert.ok(
    Math.abs((icon.y + icon.height / 2) * h - center) < 0.001,
    'icon centers on visible glyphs',
  );
  assert.ok(
    Math.abs(icon.width * w - icon.height * h) < 0.001,
    'icon stays square',
  );
  assert.ok(
    Math.abs(
      marker.y * h - (text.y * h + layout.ascent - first.ascent - fs * 0.15),
    ) < 0.001,
    'highlight pads actual glyph top',
  );
  assert.equal(
    (marker.path.match(/M/g) ?? []).length,
    layout.lines.length,
    'one stepped strip per rendered phrase',
  );
  assert.deepEqual(
    resolveTextAttachments(layers, w, h, measure),
    layers,
    'resolution is idempotent',
  );
  return layers;
}

test('native icon and multiline highlight follow movement, font changes and all aspect ratios', () => {
  let doc = fixture();
  checkAlignment(doc, 'portrait');
  doc = editLayer(
    doc,
    'portrait',
    'title',
    { y: 0.41, font: 'editorial', fontSize: 0.064, lineBreaks: [1, 3] },
    true,
    measure,
  );
  doc.customSize = { width: 1600, height: 900 };
  for (const format of [
    'portrait',
    'story',
    'square',
    'landscape',
    'print',
    'custom',
  ])
    checkAlignment(doc, format);
  const fitted = fitTextFrames(doc, ['portrait', 'square'], measure);
  checkAlignment(fitted, 'portrait');
  checkAlignment(fitted, 'square');
  documentSchema.parse(fitted);
});

test('moving an attached mark detaches at its rendered geometry and preserves its native path', () => {
  const doc = fixture();
  const marker = layersForFormat(doc, 'portrait', measure).find(
    (l) => l.attachment?.kind === 'highlight',
  );
  const moved = editLayer(
    doc,
    'portrait',
    marker.id,
    { y: 0.6 },
    false,
    measure,
  );
  const detached = layersForFormat(moved, 'portrait', measure).find(
    (l) => l.id === marker.id,
  );
  assert.equal(detached.attachment, undefined);
  assert.equal(detached.textFieldFor, undefined);
  assert.equal(detached.path, marker.path);
  assert.equal(detached.width, marker.width);
  assert.equal(detached.y, 0.6);
  const later = editLayer(
    moved,
    'portrait',
    'title',
    { y: 0.1 },
    false,
    measure,
  );
  assert.deepEqual(
    layersForFormat(later, 'portrait', measure).find((l) => l.id === marker.id),
    detached,
  );
});

test('right-aligned Arabic labels place attached icons on their physical right', () => {
  const doc = fixture();
  const text = doc.layers.find((l) => l.id === 'title');
  Object.assign(text, {
    text: 'على سفرة واحدة',
    align: 'right',
    font: 'arabic',
    lineBreaks: [2],
  });
  doc.layers.find((l) => l.attachment?.kind === 'icon').attachment.side =
    'right';
  const layers = checkAlignment(doc, 'portrait');
  const icon = layers.find((l) => l.attachment?.kind === 'icon');
  assert.ok(icon.x > text.x + text.width);
});

test('duplicate and deletion carry text annotations, while hiding text is reversible', () => {
  const doc = fixture();
  let n = 0;
  const duplicated = duplicateLayerGroup(
    doc,
    'portrait',
    'title',
    () => `copy-${n++}`,
    measure,
  );
  assert.equal(
    duplicated.document.layers.filter(
      (l) => l.attachment?.textId === duplicated.id,
    ).length,
    2,
  );
  const removed = withoutLayers(
    duplicated.document.layers,
    new Set([duplicated.id]),
  );
  assert.equal(removed.length, doc.layers.length);
  const anotherTitle = {
    ...doc.layers.find((l) => l.id === 'title'),
    id: 'second-title',
    text: 'Another title',
    lineBreaks: [],
  };
  doc.layers.push(anotherTitle);
  const edited = applyEdit(doc, {
    changes: [],
    removedIds: ['title'],
  }).document;
  assert.equal(
    edited.layers.some((l) => l.attachment?.textId === 'title'),
    false,
  );
  let hidden = editLayer(
    doc,
    'portrait',
    'title',
    { hidden: true },
    true,
    measure,
  );
  assert.equal(
    visibleLayers(layersForFormat(hidden, 'portrait', measure)).length,
    2,
  );
  hidden = editLayer(
    hidden,
    'portrait',
    'title',
    { hidden: false },
    true,
    measure,
  );
  assert.equal(
    visibleLayers(layersForFormat(hidden, 'portrait', measure)).length,
    doc.layers.length,
  );
});
