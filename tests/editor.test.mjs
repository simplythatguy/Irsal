import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign, editLayer, layersForFormat } from '../lib/document.ts';
import {
  FONT_CATALOG,
  FONT_IDS,
  fontWeight,
  fontStyle,
  typographyExploration,
} from '../lib/fonts.ts';
import { campaignSchema, layerSchema } from '../lib/validation.ts';
import { resizeBox, snapPosition, visualBounds } from '../lib/alignment.ts';
import { generationInput } from '../lib/generation-input.ts';
import { layerSvg } from '../lib/svg.ts';

const layer = {
  id: 'title',
  name: 'Title',
  type: 'text',
  role: 'title',
  text: 'Culture in motion',
  x: 0.12,
  y: 0.21,
  width: 0.3,
  height: 0.12,
  font: 'modern',
  color: '#101010',
};
const close = (a, b) =>
  assert.ok(Math.abs(a - b) < 0.00001, `${a} differs from ${b}`);

test('a new campaign is blank, independently allocated, and does not send an empty document as a refinement', () => {
  const one = blankCampaign('First'),
    two = blankCampaign('Second');
  assert.equal(campaignSchema.safeParse(one).success, true);
  assert.deepEqual(one.document.layers, []);
  assert.deepEqual(one.document.overrides, {});
  assert.equal(one.event.date, '');
  one.document.layers.push({ ...layer });
  assert.deepEqual(two.document.layers, []);
  assert.equal(generationInput(two, 'A new cultural event').current, undefined);
  assert.deepEqual(generationInput(one, 'Another event', true).assets, []);
});

test('canvas centers snap within six screen pixels, independently of poster resolution', () => {
  for (const width of [240, 600, 1200]) {
    const result = snapPosition(layer, { x: 0.35 - 4 / width, y: 0.213 }, [], {
      width,
      height: width * 1.25,
    });
    close(result.x, 0.35);
    assert.ok(result.guides.some((g) => g.axis === 'x' && g.value === 0.5));
    const outside = snapPosition(layer, { x: 0.35 - 8 / width, y: 0.213 }, [], {
      width,
      height: width * 1.25,
    });
    assert.ok(!outside.guides.some((g) => g.axis === 'x' && g.value === 0.5));
  }
});

test('element edges align, hidden layers do not attract guides, and bypass preserves free movement', () => {
  const other = {
    ...layer,
    id: 'details',
    x: 0.237,
    y: 0.8,
    width: 0.2,
    locked: true,
  };
  const position = { x: 0.232, y: 0.21 };
  const aligned = snapPosition(layer, position, [other], {
    width: 700,
    height: 900,
  });
  close(aligned.x, other.x);
  assert.ok(aligned.guides.some((g) => g.kind === 'element' && g.axis === 'x'));
  assert.equal(
    snapPosition(layer, position, [{ ...other, hidden: true }], {
      width: 700,
      height: 900,
    }).guides.filter((g) => g.kind === 'element').length,
    0,
  );
  const bypass = snapPosition(
    layer,
    position,
    [other],
    { width: 700, height: 900 },
    false,
  );
  close(bypass.x, position.x);
  assert.deepEqual(bypass.guides, []);
});

test('rotated frames clamp their visible corners to the canvas', () => {
  const rotated = { ...layer, rotation: 35 };
  const result = snapPosition(
    rotated,
    { x: -0.8, y: 1.2 },
    [],
    { width: 1080, height: 1350 },
    false,
  );
  const bounds = visualBounds({ ...rotated, ...result }, 1080 / 1350);
  assert.ok(bounds.x >= -1e-9 && bounds.y >= -1e-9);
  assert.ok(
    bounds.x + bounds.width <= 1 + 1e-9 && bounds.y + bounds.height <= 1 + 1e-9,
  );
});

test('corner resizing anchors the opposite corner, preserves aspect when requested, and stays on paper', () => {
  const changed = resizeBox(layer, 'nw', -0.04, -0.02);
  close(changed.x + changed.width, layer.x + layer.width);
  close(changed.y + changed.height, layer.y + layer.height);
  const proportional = resizeBox(layer, 'se', 0.8, 0.7, true);
  close(proportional.width / proportional.height, layer.width / layer.height);
  assert.ok(
    proportional.x + proportional.width <= 1 &&
      proportional.y + proportional.height <= 1,
  );
  const shrunk = resizeBox(layer, 'se', -1, -1);
  assert.ok(shrunk.width >= 0.02 && shrunk.height >= 0.02);
});

test('direct text edits propagate while dragging remains specific to the selected format', () => {
  const campaign = blankCampaign();
  campaign.document.layers.push(layer);
  const moved = editLayer(
    campaign.document,
    'story',
    layer.id,
    { x: 0.35, y: 0.3 },
    false,
  );
  const written = editLayer(
    moved,
    'story',
    layer.id,
    { text: 'Design\nwithout limits', font: 'pixel-line' },
    true,
  );
  assert.equal(written.layers[0].text, 'Design\nwithout limits');
  assert.equal(written.layers[0].font, 'pixel-line');
  close(written.layers[0].x, layer.x);
  close(layersForFormat(written, 'story')[0].x, 0.35);
});

test('legacy typeface IDs remain readable without a downloadable poster font library', () => {
  assert.ok(FONT_IDS.length >= 40);
  for (const id of FONT_IDS) {
    assert.equal(
      layerSchema.safeParse({ ...layer, font: id }).success,
      true,
      id,
    );
    const font = FONT_CATALOG[id];
    assert.deepEqual(font.faces, []);
    assert.match(font.family, /Arial|Georgia|Courier New/);
  }
});

test('rendering respects real font styles, Arabic direction and sanitized inline text', () => {
  assert.equal(fontWeight('pixel-line', 900), 400);
  assert.equal(fontWeight('modern', 625), 600);
  assert.equal(fontWeight('plex-serif', 625), 600);
  assert.equal(fontStyle('pixel-line', true), 'normal');
  const markup = layerSvg(
    { ...layer, text: 'أهلاً <script>', font: 'cairo' },
    1080,
    1350,
    'test',
  );
  assert.match(markup, /direction="rtl"/);
  assert.match(markup, /Arial/);
  assert.ok(!markup.includes('<script>'));
});

test('new requests explore bounded varied font shortlists while retaining recent typography context', () => {
  const first = typographyExploration('request-a', [
    'modern',
    'editorial',
    'modern',
  ]);
  const second = typographyExploration('request-b', ['modern', 'editorial']);
  assert.notDeepEqual(first.typefaceOrder, second.typefaceOrder);
  assert.ok(first.typefaceOrder.length <= 40);
  assert.ok(first.typefaceOrder.every((id) => FONT_IDS.includes(id)));
  assert.ok(first.shortlist.includes('weights'));
  assert.deepEqual(first.recentlyUsed, ['modern', 'editorial']);
});
