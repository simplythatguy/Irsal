import test from 'node:test';
import assert from 'node:assert/strict';
import {
  textFlow,
  textFlowIssues,
  cleanWrappedSeparators,
} from '../lib/text-flow.ts';
import { editLayer, textLayout, wrapText } from '../lib/document.ts';
import { layerSvg } from '../lib/svg.ts';
import { applyReflow, validateDesign } from '../lib/design-engine.ts';
import {
  assembleComposition,
  compositionLayoutSchema,
} from '../lib/design-composition.ts';

const title = {
  id: 'title',
  name: 'Title',
  type: 'text',
  role: 'title',
  text: 'Code for a Cooler City',
  x: 0.06,
  y: 0.1,
  width: 0.88,
  height: 0.5,
  font: 'modern',
  fontSize: 0.075,
  minFontSize: 0.075,
  weight: 700,
  color: '#111111',
  align: 'left',
  lineHeight: 1.1,
  lineBreaks: [3],
  textTransform: 'uppercase',
};
const document = () => ({
  version: 1,
  background: '#ffffff',
  layers: [{ ...title }],
  overrides: {},
});
const measure = (text, layer, size) => ({
  width: text.length * size * 0.45,
  ascent: size * 0.8,
  descent: size * 0.2,
});

test('wrapped inline separators disappear only at the display boundary and return in a wider format', () => {
  const layer = {
    ...title,
    role: 'details',
    text: 'November 21, 2026 | 7:30 PM',
    textTransform: undefined,
    lineBreaks: [3],
    width: 0.9,
  };
  const narrow = wrapText(layer, 1080, measure);
  assert.deepEqual(narrow, ['November 21, 2026', '7:30 PM']);
  const wide = wrapText(
    { ...layer, lineBreaks: [], fontSize: 0.04 },
    1920,
    measure,
  );
  assert.deepEqual(wide, [layer.text]);
  assert.equal(layer.text, 'November 21, 2026 | 7:30 PM');
  const svg = layerSvg(layer, 1080, 1350, 'facts', measure);
  assert.doesNotMatch(svg, />\|/);
  assert.match(svg, />7:30 PM<\/tspan>/);
});

test('separator cleanup preserves authored lists, ranges, word punctuation, blank lines and Arabic', () => {
  assert.deepEqual(
    cleanWrappedSeparators(['• Food', '• Games'], '• Food\n• Games'),
    ['• Food', '• Games'],
  );
  assert.deepEqual(
    cleanWrappedSeparators(
      ['9 AM–5 PM', '', '|x| and a|b'],
      '9 AM–5 PM\n\n|x| and a|b',
    ),
    ['9 AM–5 PM', '', '|x| and a|b'],
  );
  assert.deepEqual(
    cleanWrappedSeparators(
      ['القاهرة •', 'الجمعة مساءً'],
      'القاهرة • الجمعة مساءً',
    ),
    ['القاهرة', 'الجمعة مساءً'],
  );
  assert.deepEqual(
    cleanWrappedSeparators(['November 12', '·', '7 PM'], 'November 12 · 7 PM'),
    ['November 12', '7 PM'],
  );
  assert.deepEqual(
    cleanWrappedSeparators(
      ['Date •', 'Time |', 'Venue'],
      'Date • Time | Venue',
    ),
    ['Date', 'Time', 'Venue'],
  );
});

test('art-directed line breaks and case keep the exact approved words in one editable layer', () => {
  const copy = [{ id: 'title', role: 'title', text: title.text }];
  const {
    id: _id,
    name: _name,
    type: _type,
    role: _role,
    text: _text,
    minFontSize: _minimum,
    ...style
  } = title;
  const layout = compositionLayoutSchema(copy, []).parse({
    background: '#ffffff',
    approach: 'A deliberate two-line title',
    visuals: [],
    typography: { title: style },
  });
  const scene = assembleComposition(copy, layout);
  assert.equal(scene.layers.length, 1);
  assert.equal(scene.layers[0].text, title.text);
  assert.equal(textFlow(scene.layers[0]), 'CODE FOR A\nCOOLER CITY');
  assert.equal(textFlow(scene.layers[0], false), 'Code for a\nCooler City');
  const svg = layerSvg(scene.layers[0], 1080, 1350, 'title', measure);
  assert.equal((svg.match(/<text /g) ?? []).length, 1);
  assert.match(svg, />CODE FOR A<\/tspan>/);
  assert.match(svg, />COOLER CITY<\/tspan>/);
  assert.doesNotMatch(svg, /<path/);
});

test('each ratio can choose its phrase breaks without changing factual copy or the master', () => {
  const original = document();
  const resized = applyReflow(
    original,
    {
      layouts: [
        {
          format: 'landscape',
          patches: [
            {
              id: 'title',
              geometry: {
                x: 0.05,
                y: 0.2,
                width: 0.9,
                height: 0.5,
                fontSize: 0.07,
                minFontSize: 0.07,
                lineBreaks: [],
              },
            },
          ],
        },
      ],
    },
    ['landscape'],
  );
  assert.equal(resized.overrides.landscape[0].text, title.text);
  assert.deepEqual(resized.layers[0].lineBreaks, [3]);
  assert.deepEqual(resized.overrides.landscape[0].lineBreaks, []);
  assert.equal(
    textLayout(resized.overrides.landscape[0], 1920, 1080, measure).lines
      .length,
    1,
  );
  validateDesign(resized, new Set());
});

test('Arabic phrase breaks preserve joined words and native RTL SVG lettering', () => {
  const arabic = {
    ...title,
    text: 'مدن تعيش ملتقى العمارة والمساحات العامة',
    font: 'plex-arabic',
    align: 'right',
    lineBreaks: [2],
  };
  assert.equal(textFlow(arabic), 'مدن تعيش\nملتقى العمارة والمساحات العامة');
  const svg = layerSvg(arabic, 1080, 1350, 'arabic', measure);
  assert.match(svg, /direction="rtl"/);
  assert.match(svg, />مدن تعيش<\/tspan>/);
  assert.match(svg, /letter-spacing="0"/);
});

test('editing the wording clears stale word positions in every existing format', () => {
  const original = document();
  original.overrides.square = [{ ...title, lineBreaks: [1, 3] }];
  const edited = editLayer(
    original,
    'portrait',
    'title',
    { text: 'New words' },
    true,
  );
  for (const layer of [edited.layers[0], edited.overrides.square[0]]) {
    assert.equal(layer.text, 'New words');
    assert.equal(layer.lineBreaks, undefined);
    assert.equal(textFlow(layer), 'NEW WORDS');
  }
  const untouched = editLayer(
    original,
    'portrait',
    'title',
    { color: '#FF4500' },
    true,
  );
  assert.deepEqual(untouched.overrides.square[0].lineBreaks, [1, 3]);
  assert.deepEqual(original.layers[0].lineBreaks, [3]);
});

test('malformed or out-of-range word boundaries cannot pass generated document validation', () => {
  for (const lineBreaks of [[0], [5], [2, 2], [3, 1], [1.5]]) {
    assert.ok(textFlowIssues({ ...title, lineBreaks }).length);
    const invalid = document();
    invalid.layers[0].lineBreaks = lineBreaks;
    assert.throws(() => validateDesign(invalid, new Set()));
  }
});
