import test from 'node:test';
import assert from 'node:assert/strict';
import { layerSvg } from '../lib/svg.ts';
import {
  compositionLayoutSchema,
  assembleComposition,
  approvedCopyIssues,
} from '../lib/design-composition.ts';

const copy = [
  { id: 'title', role: 'title', text: 'Code for a Cooler City' },
  { id: 'date', role: 'details', text: 'November 14, 2026' },
];
const style = {
  x: 0.06,
  y: 0.1,
  width: 0.88,
  height: 0.2,
  color: '#111111',
  font: 'modern',
  fontSize: 0.08,
  weight: 700,
  align: 'left',
  lineHeight: 1.1,
};
const scene = () => ({
  background: '#ffffff',
  approach: 'A clear typographic composition',
  visuals: [],
  typography: {
    title: { ...style },
    date: { ...style, y: 0.8, fontSize: 0.03 },
  },
});

test('approved copy is placed exactly once and cannot be rewritten by a layout response', () => {
  const schema = compositionLayoutSchema(copy, []);
  const result = assembleComposition(copy, schema.parse(scene()));
  assert.deepEqual(
    result.layers.map((layer) => [layer.id, layer.text]),
    copy.map((item) => [item.id, item.text]),
  );
  assert.equal(result.layers[0].type, 'text');
  assert.equal(result.layers[0].role, 'title');
  const rewritten = scene();
  rewritten.typography.title.text = 'Invented title';
  assert.equal(schema.safeParse(rewritten).success, false);
  const missing = scene();
  delete missing.typography.date;
  assert.equal(schema.safeParse(missing).success, false);
});

test('the reference cannot become an asset and visual IDs cannot collide with factual IDs', () => {
  const asset = '/api/assets/11111111-1111-1111-1111-111111111111';
  const schema = compositionLayoutSchema(copy, [asset]);
  const value = scene();
  value.visuals.push({
    name: 'Artwork',
    type: 'image',
    role: 'artwork',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    color: '#ffffff',
    src: '/api/assets/reference',
  });
  assert.equal(schema.safeParse(value).success, false);
  value.visuals[0].src = asset;
  const result = assembleComposition(copy, schema.parse(value));
  assert.equal(result.layers[0].type, 'image');
  assert.ok(result.layers.slice(1).every((layer) => layer.type === 'text'));
  assert.equal(
    new Set(result.layers.map((layer) => layer.id)).size,
    result.layers.length,
  );
  assert.equal(
    compositionLayoutSchema(copy, []).safeParse(value).success,
    false,
  );
});

test('the full event title remains editable as one semantic title', () => {
  assert.deepEqual(approvedCopyIssues(copy, 'CODE FOR A\nCOOLER CITY'), []);
  const split = [
    { id: 'title', role: 'title', text: 'Back to the Future of' },
    { id: 'title-2', role: 'title', text: 'Computing' },
  ];
  assert.equal(
    approvedCopyIssues(split, 'Back to the Future of Computing').length,
    2,
  );
});

test('a named vector gesture requires drawable geometry and an image requires its allowed source', () => {
  const value = scene();
  const visual = {
    name: 'Blueprint grid',
    role: 'decoration',
    type: 'path',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    color: '#aaccdd',
  };
  value.visuals = [visual];
  const schema = compositionLayoutSchema(copy, ['/api/assets/available']);
  assert.equal(schema.safeParse(value).success, false);
  visual.path = 'M0 200H1000 M0 400H1000';
  visual.stroke = '#aaccdd';
  visual.strokeWidth = 0.002;
  visual.fillMode = 'none';
  assert.equal(schema.safeParse(value).success, true);
  const rendered = layerSvg(
    assembleComposition(copy, schema.parse(value)).layers[0],
    1080,
    1350,
    'grid',
  );
  assert.match(rendered, /fill="none"/);
  assert.match(rendered, /stroke="#aaccdd"/);
  assert.match(rendered, /d="M0 200H1000 M0 400H1000"/);
  value.visuals = [{ ...visual, type: 'image' }];
  assert.equal(schema.safeParse(value).success, false);
  delete value.visuals[0].path;
  value.visuals[0].src = '/api/assets/available';
  assert.equal(schema.safeParse(value).success, false);
  delete value.visuals[0].stroke;
  delete value.visuals[0].strokeWidth;
  delete value.visuals[0].fillMode;
  assert.equal(schema.safeParse(value).success, true);
});
