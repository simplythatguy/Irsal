import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleDocument, textLayout, graphemeCount } from '../lib/document.ts';
import {
  applyReflow,
  applyReview,
  applyEdit,
  reflowSchema,
  reviewSchema,
  editSchema,
  validateDesign,
  assetSet,
} from '../lib/design-engine.ts';
import { auditDesign, fitTextFrames } from '../lib/design-audit.ts';
import { layerSvg } from '../lib/svg.ts';
import { isCopyOnlyEdit } from '../lib/design-preservation.ts';
import {
  generateGeminiImage,
  generateGeminiStructured,
  retryGeminiOperation,
  GeminiError,
} from '../lib/gemini.ts';
import { z } from 'zod';
import {
  contentPolicy,
  contentIssues,
  requireUsableConcept,
  DesignConceptError,
} from '../lib/design-content.ts';

test('a long source brief is not an instruction to cram every fact onto the announcement', () => {
  const brief =
    'A hackathon with workshops, five prize categories, mentor sessions, a full schedule and two contact channels.';
  assert.equal(contentPolicy(brief).density, 'focused');
  assert.equal(
    contentIssues(brief, [{ text: 'detail '.repeat(95) }]).length,
    1,
  );
  assert.equal(
    contentPolicy('Include all details on the poster. ' + brief).density,
    'detailed',
  );
  assert.deepEqual(
    contentIssues('Include all details on the poster. ' + brief, [
      { text: 'detail '.repeat(95) },
    ]),
    [],
  );
});

test('Arabic requests to preserve all poster details also receive the detailed content policy', () => {
  assert.equal(
    contentPolicy('ضع جميع التفاصيل على الملصق').density,
    'detailed',
  );
  assert.equal(
    contentPolicy('احتفظ بكل المعلومات في التصميم').density,
    'detailed',
  );
  assert.equal(contentPolicy('أمسية شعر وإلقاء مفتوح').density, 'focused');
});

test('small Arabic supporting copy is enlarged before being accepted for a phone poster', () => {
  const document = sampleDocument();
  const date = document.layers.find((layer) => layer.id === 'date');
  date.text = 'السبت ٢٠ فبراير ٢٠٢٧';
  date.font = 'plex-arabic';
  date.fontSize = 0.028;
  date.minFontSize = 0.028;
  const measure = (text) => ({ width: text.length * 4, ascent: 8, descent: 2 });
  assert.ok(
    auditDesign(document, 'portrait', measure).critical.some(
      (issue) => issue.startsWith('date: text is') && issue.includes('13px'),
    ),
  );
  const fitted = fitTextFrames(document, ['portrait'], measure);
  assert.ok(
    fitted.layers.find((layer) => layer.id === 'date').fontSize * 360 >=
      13 - 1e-9,
  );
});

test('visual review cannot fight the readable-size floor by repeatedly shrinking event details', () => {
  const doc = sampleDocument();
  const repair = {
    verdict: 'repair',
    issues: ['Make room for facts'],
    fixes: [
      {
        format: 'portrait',
        id: 'date',
        patch: { fontSize: 0.02, minFontSize: 0.02 },
      },
    ],
  };
  const first = applyReview(doc, repair, ['portrait']);
  const second = applyReview(first, repair, ['portrait']);
  const date = second.layers.find((layer) => layer.id === 'date');
  assert.ok(date.fontSize * 360 >= 12 - 1e-9);
  assert.equal(
    date.fontSize,
    first.layers.find((layer) => layer.id === 'date').fontSize,
  );
});

test('fictional sponsorship cannot silently become an organizer or an unqualified poster claim', () => {
  const brief =
    '**Sponsored by**\n\nAcme Labs *(fictional sponsorship for this mock event)*';
  assert.equal(contentPolicy(brief).qualifiedSponsors[0].subject, 'Acme Labs');
  assert.ok(contentIssues(brief, [{ text: 'Acme Labs presents' }]).length);
  assert.deepEqual(
    contentIssues(brief, [{ text: 'Acme Labs — fictional sponsor' }]),
    [],
  );
  assert.deepEqual(contentIssues(brief, [{ text: 'An open hackathon' }]), []);
  assert.ok(contentIssues(brief, [], { organizer: 'Acme Labs' }).length);
  assert.deepEqual(
    contentIssues('Sponsored by Acme Labs', [
      { text: 'Sponsored by Acme Labs' },
    ]),
    [],
  );
});

test('a flattened visual reference cannot leak into the editable design, even as an allowed asset', () => {
  const doc = sampleDocument();
  const image = doc.layers.find((layer) => layer.type === 'image');
  image.src = '/api/assets/11111111-2222-4333-8444-555555555555';
  doc.artDirection = {
    name: 'Reference test',
    concept: '',
    visualStyle: '',
    palette: ['#000000', '#ffffff'],
    typography: '',
    layout: '',
    artworkMode: 'none',
    artworkPrompt: '',
    artworkUrl: '',
    artworkRatio: '4:5',
    referenceUrl: image.src,
  };
  assert.throws(() => validateDesign(doc, assetSet(doc)), /reference/);
});

test('both-bad selection rejects the concept instead of silently proceeding with the less bad candidate', () => {
  const doc = sampleDocument();
  assert.throws(
    () =>
      requireUsableConcept(
        {
          index: 0,
          verdict: 'redesign',
          reason: 'Unrelated visual',
          issues: ['Missing event category'],
        },
        doc,
      ),
    DesignConceptError,
  );
  assert.doesNotThrow(() =>
    requireUsableConcept(
      { index: 0, verdict: 'repair', reason: 'Adjust spacing', issues: [] },
      doc,
    ),
  );
});

test('phone microtype is a publishing defect even when it fits and does not collide', () => {
  const doc = sampleDocument();
  doc.layers = [
    {
      ...doc.layers.find((l) => l.role === 'title'),
      id: 'venue',
      role: 'details',
      text: 'Foundry Hall',
      fontSize: 0.021,
      minFontSize: 0.021,
      x: 0.1,
      y: 0.7,
      width: 0.8,
      height: 0.2,
    },
  ];
  assert.ok(
    auditDesign(doc, 'portrait', measure).critical.some((issue) =>
      issue.includes('delivery width'),
    ),
  );
});

const measure = (text, _layer, size) => ({
  width: text.length * size * 0.5,
  ascent: size * 0.8,
  descent: size * 0.2,
});
test('font measurement controls wrapping and enforces a readable minimum instead of shrinking indefinitely', () => {
  const layer = {
    ...sampleDocument().layers.find((l) => l.id === 'title'),
    text: 'Wide Words',
    width: 0.3,
    height: 0.05,
    fontSize: 0.1,
    minFontSize: 0.08,
  };
  const fit = textLayout(layer, 1000, 1000, measure);
  assert.equal(fit.fontSize, 0.08);
  assert.equal(fit.overflow, true);
  assert.deepEqual(fit.lines, ['Wide', 'Words']);
  assert.equal(graphemeCount('👨‍👩‍👧‍👦é'), 2);
});

test('rendering escapes user copy and paths while retaining gradients, rotation and rounded corners', () => {
  const text = layerSvg(
    {
      ...sampleDocument().layers.find((l) => l.type === 'text'),
      text: '<script>alert("x")</script>',
    },
    1080,
    1350,
    'test',
    measure,
  );
  assert.ok(!text.includes('<script>'));
  assert.ok(text.includes('&lt;script&gt;'));
  const shape = {
    id: 'art',
    name: 'Art',
    role: 'artwork',
    type: 'rect',
    x: 0.1,
    y: 0.1,
    width: 0.5,
    height: 0.3,
    color: '#ffffff',
    rotation: 12,
    radius: 0.04,
    gradient: { angle: 90, from: '#112233', to: '#445566' },
  };
  const svg = layerSvg(shape, 1000, 1000, 'shape');
  assert.match(svg, /linearGradient/);
  assert.match(svg, /rotate\(12/);
  assert.match(svg, /rx="40"/);
  assert.ok(
    !layerSvg(
      { ...shape, type: 'path', path: 'M0 0 "><script>' },
      1000,
      1000,
      'path',
    ).includes('<script>'),
  );
});

test('reflow can move artwork and type but cannot drop, duplicate or rewrite content', () => {
  const doc = sampleDocument();
  const input = {
    layouts: [
      {
        format: 'square',
        patches: doc.layers.map((l) => ({
          id: l.id,
          geometry: { x: 0.05, width: 0.9 },
        })),
      },
    ],
  };
  const result = applyReflow(doc, reflowSchema.parse(input), ['square']);
  assert.equal(result.overrides.square[0].x, 0.05);
  assert.deepEqual(
    result.overrides.square.map((l) => l.text),
    doc.layers.map((l) => l.text),
  );
  assert.deepEqual(result.layers, doc.layers);
  assert.throws(() => applyReflow(doc, { layouts: [] }, ['square']));
  assert.throws(() =>
    applyReflow(
      doc,
      {
        layouts: [
          { format: 'square', patches: input.layouts[0].patches.slice(1) },
        ],
      },
      ['square'],
    ),
  );
  assert.throws(() =>
    applyReflow(doc, { layouts: [input.layouts[0], input.layouts[0]] }, [
      'square',
      'story',
    ]),
  );
});

test('visual repairs preserve assets, copy, locked layers and unrelated formats', () => {
  const doc = sampleDocument();
  doc.layers[0].locked = true;
  const review = reviewSchema.parse({
    verdict: 'repair',
    issues: ['spacing'],
    fixes: [
      { format: 'portrait', id: doc.layers[0].id, patch: { x: 0.2 } },
      { format: 'portrait', id: 'title', patch: { y: 0.2 } },
    ],
  });
  const result = applyReview(doc, review, ['portrait']);
  assert.deepEqual(result.layers[0], doc.layers[0]);
  assert.equal(result.layers.find((l) => l.id === 'title').y, 0.2);
  assert.deepEqual(
    result.layers.map((l) => l.text),
    doc.layers.map((l) => l.text),
  );
  assert.throws(() => applyReview(doc, review, ['story']));
  assert.deepEqual(assetSet(result), assetSet(doc));
});

test('registered artwork variants retain lineage while unregistered image substitutions fail', () => {
  const doc = sampleDocument();
  const src = doc.layers.find((l) => l.type === 'image').src;
  doc.artDirection = {
    name: 'Test',
    concept: 'Test',
    visualStyle: 'Test',
    palette: ['#ffffff', '#000000'],
    typography: 'Test',
    layout: 'Test',
    artworkPrompt: 'Test',
    artworkMode: 'generate',
    artworkUrl: src,
    artworkRatio: '4:5',
    variants: { landscape: '/api/assets/aaaa-bbbb' },
  };
  const next = applyReflow(
    doc,
    {
      layouts: [
        {
          format: 'landscape',
          patches: doc.layers.map((l) => ({ id: l.id, geometry: {} })),
        },
      ],
    },
    ['landscape'],
  );
  assert.equal(
    next.overrides.landscape.find((l) => l.type === 'image').src,
    '/api/assets/aaaa-bbbb',
  );
  validateDesign(next, assetSet(next));
  next.overrides.landscape.find((l) => l.type === 'image').src =
    '/api/assets/cccc-dddd';
  assert.throws(() => validateDesign(next, assetSet(next)));
});

test('adding a requested fact preserves every format and cannot remove locked content', () => {
  const doc = sampleDocument();
  doc.layers[0].locked = true;
  doc.overrides.square = doc.layers.map((l) => ({ ...l }));
  const addition = {
    ...doc.layers.find((l) => l.type === 'text'),
    id: 'speaker',
    text: 'Dr. Leila Mansour',
    locked: false,
  };
  const result = applyEdit(
    doc,
    editSchema.parse({
      event: {
        title: 'Test',
        organizer: '',
        date: '',
        time: '',
        venue: '',
        description: '',
        website: '',
      },
      message: 'Speaker added.',
      changes: [],
      additions: [addition],
      removedIds: [doc.layers[0].id],
    }),
  );
  assert.ok(result.document.layers.some((l) => l.id === doc.layers[0].id));
  assert.equal(
    result.document.overrides.square.find((l) => l.id === 'speaker').text,
    'Dr. Leila Mansour',
  );
  assert.equal(result.reflow, true);
});

test('wording edits retain assets and request reflow, while color edits preserve layout', () => {
  const doc = sampleDocument();
  doc.overrides.story = doc.layers.map((l) => ({ ...l, y: l.y * 0.8 }));
  const event = {
    title: 'Changed',
    organizer: '',
    date: '',
    time: '',
    venue: '',
    description: '',
    website: '',
  };
  const result = applyEdit(
    doc,
    editSchema.parse({
      event,
      message: 'Title changed.',
      changes: [{ id: 'title', patch: { text: 'Changed' } }],
    }),
  );
  assert.equal(result.reflow, true);
  assert.equal(
    result.document.overrides.story.find((l) => l.id === 'title').text,
    'Changed',
  );
  assert.equal(
    result.document.overrides.story.find((l) => l.id === 'title').y,
    doc.overrides.story.find((l) => l.id === 'title').y,
  );
  assert.deepEqual(assetSet(result.document), assetSet(doc));
  const color = applyEdit(
    doc,
    editSchema.parse({
      event,
      message: 'Color changed.',
      changes: [{ id: 'title', patch: { color: '#123456' } }],
    }),
  );
  assert.equal(color.reflow, false);
});

test('copy-only edits are distinguished from image, geometry and style changes', () => {
  const before = sampleDocument(),
    after = structuredClone(before);
  after.layers.find((l) => l.type === 'text' && l.role !== 'title').text =
    'Updated invitation';
  assert.equal(isCopyOnlyEdit(before, after), true);
  after.layers[0].x += 0.01;
  assert.equal(isCopyOnlyEdit(before, after), false);
  after.layers[0].x = before.layers[0].x;
  after.layers.find((l) => l.type === 'image').src = '/assets/changed.jpg';
  assert.equal(isCopyOnlyEdit(before, after), false);
});

test('actual text collisions, overflow and story unsafe areas are rejected by deterministic review', () => {
  const doc = sampleDocument();
  const title = doc.layers.find((l) => l.id === 'title');
  doc.layers = [
    {
      ...title,
      text: 'Title',
      x: 0.1,
      y: 0.01,
      width: 0.8,
      height: 0.2,
      fontSize: 0.1,
      minFontSize: 0.1,
    },
    {
      ...title,
      id: 'subtitle',
      text: 'Subtitle',
      x: 0.1,
      y: 0.02,
      width: 0.8,
      height: 0.2,
      fontSize: 0.1,
      minFontSize: 0.1,
    },
  ];
  doc.overrides.story = doc.layers;
  const audit = auditDesign(doc, 'story', measure);
  assert.ok(audit.critical.some((x) => x.includes('safe area')));
  assert.ok(audit.critical.some((x) => x.includes('overlaps')));
  doc.layers[0].hidden = true;
  assert.throws(() => validateDesign(doc, assetSet(doc)));
});

test('text frame fitting keeps the chosen type size and puts story text inside the safe area', () => {
  const doc = sampleDocument();
  doc.layers = [
    {
      ...doc.layers.find((l) => l.id === 'title'),
      text: 'Event',
      x: 0.1,
      y: 0.84,
      width: 0.8,
      height: 0.01,
      fontSize: 0.1,
      minFontSize: 0.1,
    },
  ];
  doc.overrides.story = doc.layers;
  const fitted = fitTextFrames(doc, ['story'], measure);
  assert.equal(fitted.overrides.story[0].fontSize, 0.1);
  assert.ok(fitted.overrides.story[0].height > 0.01);
  assert.equal(auditDesign(fitted, 'story', measure).critical.length, 0);
  assert.deepEqual(fitted.layers, doc.layers);
});

test('multimodal design requests attach actual image pixels without moving credentials into the body', async () => {
  const image = { mimeType: 'image/png', data: 'aGVsbG8=' };
  let captured;
  await generateGeminiStructured(
    z.object({ ok: z.boolean() }),
    'Review.',
    {},
    { apiKey: 'secret', images: [image] },
    async (_url, init) => {
      captured = JSON.parse(init.body);
      return Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: { parts: [{ text: '{"ok":true}' }] },
          },
        ],
      });
    },
  );
  assert.deepEqual(captured.contents[0].parts[1], {
    text: 'Image index 0 (zero-based).',
  });
  assert.deepEqual(captured.contents[0].parts[2], { inlineData: image });
  assert.ok(!JSON.stringify(captured).includes('secret'));
});

test('measured reflow resolves long words and crowded story columns without changing copy or locked artwork', () => {
  const doc = sampleDocument();
  const title = doc.layers.find((l) => l.id === 'title');
  const art = { ...doc.layers.find((l) => l.type === 'image'), locked: true };
  doc.overrides.story = [
    art,
    {
      ...title,
      text: 'Designing\nOrganizations\nThat Learn',
      x: 0.06,
      y: 0.72,
      width: 0.84,
      height: 0.1,
      fontSize: 0.2,
      minFontSize: 0.2,
    },
    {
      ...title,
      id: 'details',
      role: 'details',
      text: 'November 18, 2026 at 6:30 PM',
      x: 0.06,
      y: 0.82,
      width: 0.84,
      height: 0.03,
      fontSize: 0.035,
      minFontSize: 0.035,
    },
  ];
  const fitted = fitTextFrames(doc, ['story'], measure);
  assert.deepEqual(
    fitted.overrides.story.map((l) => l.text),
    doc.overrides.story.map((l) => l.text),
  );
  assert.deepEqual(fitted.overrides.story[0], art);
  assert.deepEqual(auditDesign(fitted, 'story', measure).critical, []);
  assert.ok(fitted.overrides.story[1].fontSize > 0.1);
});

test('image crops use continuous focal positions and retain their natural proportions', () => {
  const l = {
    ...sampleDocument().layers.find((l) => l.type === 'image'),
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    fit: 'cover',
    focalY: 30,
  };
  const svg = layerSvg(l, 1000, 500, 'crop', undefined, undefined, {
    width: 1000,
    height: 1000,
  });
  assert.match(svg, /<image[^>]+y="-150"[^>]+width="1000" height="1000"/);
  assert.ok(!svg.includes('fill="#000000"'));
});

test('transient provider refusals retry once while quota errors and timeouts do not repeat billable work', async () => {
  let attempts = 0;
  const result = await retryGeminiOperation(
    async () => {
      if (++attempts === 1) throw new GeminiError('Outage', 503, true);
      return 'ready';
    },
    async () => {},
  );
  assert.equal(result, 'ready');
  assert.equal(attempts, 2);
  attempts = 0;
  await assert.rejects(
    retryGeminiOperation(
      async () => {
        attempts++;
        throw new GeminiError('Quota', 429);
      },
      async () => {},
    ),
  );
  assert.equal(attempts, 1);
  attempts = 0;
  await assert.rejects(
    retryGeminiOperation(
      async () => {
        attempts++;
        throw new GeminiError('Outage', 503, true);
      },
      async () => {},
    ),
  );
  assert.equal(attempts, 2);
});

test('artwork adapter requests a separate image and rejects missing or unsafe data', async () => {
  const image = { mimeType: 'image/jpeg', data: 'aGVsbG8=' };
  const result = await generateGeminiImage(
    'Artwork without lettering.',
    { apiKey: 'secret', aspectRatio: '4:5' },
    async (url, init) => {
      assert.match(url, /gemini-3-pro-image:generateContent$/);
      const body = JSON.parse(init.body);
      assert.equal(body.generationConfig.imageConfig.aspectRatio, '4:5');
      assert.ok(!init.body.includes('secret'));
      return Response.json({
        candidates: [{ content: { parts: [{ inlineData: image }] } }],
      });
    },
  );
  assert.deepEqual(result, image);
  await assert.rejects(
    generateGeminiImage('Artwork', { apiKey: 'secret' }, async () =>
      Response.json({ candidates: [{ content: { parts: [] } }] }),
    ),
    GeminiError,
  );
});
