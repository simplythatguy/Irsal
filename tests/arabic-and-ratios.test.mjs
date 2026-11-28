import test from 'node:test';
import assert from 'node:assert/strict';
import { FONT_CATALOG, textTracking } from '../lib/fonts.ts';
import { layersForFormat, dimensions } from '../lib/document.ts';
import { layerSvg } from '../lib/svg.ts';
import { documentSchema } from '../lib/validation.ts';

const headline = {
  id: 'title',
  name: 'Arabic headline',
  type: 'text',
  role: 'title',
  text: 'على مهل — أثرًا',
  font: 'aref-ruqaa',
  weight: 700,
  color: '#202020',
  x: 0.08,
  y: 0.1,
  width: 0.8,
  height: 0.18,
  fontSize: 0.075,
  minFontSize: 0.075,
  tracking: 5,
  align: 'right',
};
const doc = {
  version: 1,
  background: '#faf5ed',
  overrides: {},
  layers: [
    headline,
    {
      id: 'image',
      name: 'Art',
      type: 'image',
      role: 'artwork',
      src: '/api/assets/ratio-test.png',
      fit: 'cover',
      x: 0.1,
      y: 0.35,
      width: 0.8,
      height: 0.4,
      color: '#000000',
    },
    ...['date', 'venue'].map((id, i) => ({
      ...headline,
      id,
      role: 'details',
      text: id,
      y: 0.81 + i * 0.08,
      fontSize: 0.03,
      minFontSize: 0.03,
      height: 0.05,
    })),
  ],
};

test('Arabic shaping uses zero tracking in exported text, including mixed-script copy', () => {
  assert.equal(textTracking('على مهل', 5), 0);
  assert.equal(textTracking('Event · مؤتمر', 5), 0);
  assert.equal(textTracking('Event', 5), 5);
  const svg = layerSvg(headline, 1080, 1350, 'arabic-test');
  assert.match(svg, /letter-spacing="0"/);
  assert.match(svg, /direction="rtl"/);
  assert.match(svg, /على مهل/);
});

test('legacy Arabic font IDs use system fallbacks without local font downloads', () => {
  for (const id of ['plex-arabic', 'aref-ruqaa', 'rakkas', 'el-messiri']) {
    const info = FONT_CATALOG[id];
    assert.deepEqual(info.faces, []);
    assert.match(info.family, /Arial|Georgia/);
  }
});

test('uncomposed ratios preserve image and vector proportions, copy, and separation', () => {
  for (const format of ['story', 'square', 'landscape', 'print', 'custom']) {
    const input = { ...doc, customSize: { width: 1440, height: 1080 } };
    const target = dimensions(input, format);
    const layers = layersForFormat(input, format);
    assert.deepEqual(
      layers.map((l) => l.id),
      doc.layers.map((l) => l.id),
    );
    assert.deepEqual(
      layers.map((l) => l.text),
      doc.layers.map((l) => l.text),
    );
    for (let i = 0; i < layers.length; i++) {
      const before = doc.layers[i],
        after = layers[i];
      const sourceRatio = (before.width * 1080) / (before.height * 1350);
      assert.ok(
        Math.abs(
          (after.width * target.width) / (after.height * target.height) -
            sourceRatio,
        ) < 1e-10,
      );
      if (before.type === 'text')
        assert.ok(
          Math.abs(
            after.fontSize / after.width - before.fontSize / before.width,
          ) < 1e-10,
        );
    }
    assert.ok(layers[2].y + layers[2].height < layers[3].y);
    if (format === 'story')
      for (const l of layers)
        assert.ok(l.y >= 0.14 && l.y + l.height <= 0.84 + 1e-10);
  }
});

test('reviewed aspect-ratio layouts remain authoritative', () => {
  const approved = doc.layers.map((l) => ({ ...l, x: l.x + 0.01 }));
  assert.equal(
    layersForFormat(
      { ...doc, overrides: { landscape: approved } },
      'landscape',
    ),
    approved,
  );
});

test('proportionally scaled hairline rules and small legacy metadata remain valid documents', () => {
  const input = structuredClone(doc);
  input.layers[1].minFontSize = 0.01; // Observed on an old generated image layer.
  input.layers.push({
    id: 'rule',
    name: 'Hairline divider',
    type: 'rect',
    role: 'decoration',
    x: 0.05,
    y: 0.775,
    width: 0.9,
    height: 0.001,
    color: '#888888',
  });
  input.customSize = { width: 5000, height: 200 };
  for (const format of ['story', 'square', 'landscape', 'print', 'custom']) {
    const layers = layersForFormat(input, format);
    assert.equal(
      documentSchema.safeParse({ ...input, overrides: { [format]: layers } })
        .success,
      true,
      format,
    );
    const target = dimensions(input, format);
    const rule = layers.at(-1);
    assert.ok(
      Math.abs(
        (rule.width * target.width) / (rule.height * target.height) -
          (0.9 * 1080) / (0.001 * 1350),
      ) < 1e-6,
    );
  }
});
