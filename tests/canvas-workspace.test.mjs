import test from 'node:test';
import assert from 'node:assert/strict';
import { blankCampaign, sampleDocument, editLayer } from '../lib/document.ts';
import {
  addCanvas,
  canvasesFor,
  selectCanvas,
  syncCanvases,
  removeCanvas,
  renameCanvas,
  eventPosterCanvas,
} from '../lib/canvases.ts';
import {
  canvasUnchanged,
  applyCanvasResult,
  appendCanvasResult,
  layoutCanvases,
  fitCamera,
  zoomCamera,
  syncLinkedCanvasText,
  MIN_ZOOM,
  MAX_ZOOM,
} from '../lib/canvas-workspace.ts';
import { campaignSchema } from '../lib/validation.ts';

const first = () => ({
  ...blankCampaign(),
  id: 'design-a',
  document: sampleDocument(),
});

test('library preview uses the latest completed poster regardless of selection', () => {
  const original = first();
  let current = addCanvas(original, 'main', 'square', true, 'latest');
  current.canvases[1].document.background = '#ff4500';
  current = addCanvas(current, 'latest', 'story', false, 'unfinished', true);
  current = selectCanvas(current, 'main');

  assert.equal(current.activeCanvasId, 'main');
  assert.equal(eventPosterCanvas(current)?.id, 'latest');
  assert.equal(eventPosterCanvas(current)?.document.background, '#ff4500');
  assert.equal(eventPosterCanvas(first())?.id, 'main');
  assert.equal(eventPosterCanvas(blankCampaign()), undefined);
});

test('renaming a poster preserves artwork, selection and sibling names', () => {
  const original = addCanvas(first(), 'main', 'story', true, 'story');
  const next = renameCanvas(original, 'main', '  Opening night  ');
  assert.equal(canvasesFor(next)[0].name, 'Opening night');
  assert.equal(next.activeCanvasId, original.activeCanvasId);
  assert.deepEqual(next.document, original.document);
  assert.deepEqual(next.event, original.event);
  assert.equal(canvasesFor(next)[1].name, canvasesFor(original)[1].name);
  assert.equal(canvasesFor(original)[0].name, 'Poster');
  assert.throws(() => renameCanvas(original, 'main', '  '));
  assert.throws(() => renameCanvas(original, 'main', 'x'.repeat(101)));
  assert.equal(renameCanvas(original, 'missing', 'Safe'), original);
});

test('a job updates its captured poster after selection changes and preserves the other poster and draft', () => {
  const source = first();
  let current = addCanvas(source, 'main', 'square', true, 'second');
  current = syncCanvases({
    ...current,
    composerDraft: 'My next request',
    document: { ...current.document, background: '#112233' },
  });
  assert.equal(canvasUnchanged(source, current), true);
  const result = { ...source.document, background: '#987654' };
  const applied = applyCanvasResult(current, source, (value) => ({
    ...value,
    document: result,
  }));
  assert.equal(applied.activeCanvasId, 'second');
  assert.equal(applied.document.background, '#112233');
  assert.equal(applied.composerDraft, 'My next request');
  assert.equal(canvasesFor(applied)[0].document.background, '#987654');
  assert.equal(applied.canvasFormat, 'square');
});

test('jobs reject newer edits, size changes, deleted posters, changed facts and a different conversation', () => {
  const source = first();
  assert.equal(
    canvasUnchanged(source, {
      ...source,
      document: { ...source.document, background: '#112233' },
    }),
    false,
  );
  assert.equal(
    canvasUnchanged(source, { ...source, canvasFormat: 'story' }),
    false,
  );
  assert.equal(
    canvasUnchanged(
      source,
      removeCanvas(addCanvas(source, 'main', 'square', true, 'second'), 'main'),
    ),
    false,
  );
  assert.equal(
    canvasUnchanged(source, {
      ...source,
      event: { ...source.event, venue: 'New venue' },
    }),
    false,
  );
  assert.equal(canvasUnchanged(source, { ...source, id: 'design-b' }), false);
  assert.equal(canvasUnchanged(source, structuredClone(source)), true);
});

test('a persisted, schema-normalized document still matches its original job snapshot', () => {
  const source = first();
  source.document.preparedFormats = ['portrait'];
  source.document.overrides.custom = undefined;
  const saved = campaignSchema.parse(JSON.parse(JSON.stringify(source)));
  assert.notEqual(
    JSON.stringify(source.document),
    JSON.stringify(saved.document),
  );
  assert.equal(canvasUnchanged(source, saved), true);
  saved.document.layers[0].x += 0.01;
  assert.equal(canvasUnchanged(source, saved), false);
});

test('conflicting work is retained beside newer edits without changing selection or losing locks', () => {
  const source = first();
  source.document.layers[0].locked = true;
  const current = {
    ...source,
    document: { ...source.document, background: '#123456' },
  };
  const appended = appendCanvasResult(
    current,
    source,
    source.document,
    'Generated version',
    'result',
  );
  assert.equal(appended.document.background, '#123456');
  assert.equal(appended.activeCanvasId, current.activeCanvasId);
  assert.equal(canvasesFor(appended)[1].document.layers[0].locked, true);
  assert.notEqual(canvasesFor(appended)[1].document, source.document);
  let full = current;
  for (let i = 1; i < 12; i++)
    full = appendCanvasResult(
      full,
      source,
      source.document,
      'Version',
      String(i),
    );
  assert.throws(
    () => appendCanvasResult(full, source, source.document, 'Over limit'),
    /12 designs/,
  );
});

test('format recovery, prepared sizes and source links survive save and selection independently', () => {
  const source = first();
  source.generation = {
    pipeline: 'visual-direction-v3',
    timings: { total_ms: 123 },
  };
  source.document.preparedFormats = ['portrait'];
  let current = addCanvas(source, 'main', 'story', false, 'story');
  current.canvases[1].sourceCanvasId = 'main';
  current.generation = {
    pipeline: 'visual-direction-v3',
    timings: {},
    recovery: {
      kind: 'completion',
      brief: 'Event brief',
      feedback: 'Interrupted',
      reviewed: [],
      reflow: true,
    },
  };
  current = campaignSchema.parse(
    JSON.parse(JSON.stringify(syncCanvases(current))),
  );
  assert.equal(current.canvases[1].sourceCanvasId, 'main');
  const master = selectCanvas(current, 'main');
  assert.equal(master.generation.recovery, undefined);
  assert.equal(master.generation.timings.total_ms, 123);
  assert.deepEqual(master.document.preparedFormats, ['portrait']);
  assert.equal(
    selectCanvas(master, 'story').generation.recovery.feedback,
    'Interrupted',
  );
});

test('a nonactive poster result reconciles wording without inferring changes from the selected poster', () => {
  const source = first();
  const current = addCanvas(source, 'main', 'square', true, 'other');
  const title = source.document.layers.find((layer) => layer.role === 'title');
  const next = applyCanvasResult(current, source, (value) => ({
    ...value,
    document: editLayer(
      value.document,
      'portrait',
      title.id,
      { text: 'New title' },
      true,
    ),
  }));
  assert.equal(next.activeCanvasId, 'other');
  assert.equal(next.event.title, 'New title');
  assert.notEqual(
    next.document.layers.find((layer) => layer.id === title.id).text,
    'New title',
  );
});

test('board placement stays stable as posters are added and cameras fit mobile and desktop', () => {
  const source = first();
  const one = layoutCanvases(canvasesFor(source));
  const two = layoutCanvases(
    canvasesFor(addCanvas(source, 'main', 'landscape', true, 'wide')),
  );
  assert.deepEqual(one[0], two[0]);
  assert.ok(two[1].x > two[0].x + two[0].width);
  for (const [width, height] of [
    [320, 480],
    [768, 800],
    [1440, 900],
  ]) {
    const camera = fitCamera(one, width, height);
    assert.ok(camera.x >= 0);
    assert.ok(camera.x + one[0].width * camera.zoom <= width);
    assert.ok(camera.y + one[0].height * camera.zoom <= height);
  }
});

test('zoom preserves the world position under the cursor and clamps excessive input', () => {
  const camera = { x: -100, y: 25, zoom: 0.6 },
    point = { x: 170, y: 320 };
  for (const zoom of [0.3, 1.2, 1e9, 1e-9]) {
    const next = zoomCamera(camera, zoom, point);
    assert.ok(next.zoom >= MIN_ZOOM && next.zoom <= MAX_ZOOM);
    assert.ok(
      Math.abs(
        (point.x - camera.x) / camera.zoom - (point.x - next.x) / next.zoom,
      ) < 1e-8,
    );
    assert.ok(
      Math.abs(
        (point.y - camera.y) / camera.zoom - (point.y - next.y) / next.zoom,
      ) < 1e-8,
    );
  }
});

test('centering keeps portrait, wide and multiple posters inside the space between controls', () => {
  const posters = [
    { id: 'portrait', x: 0, y: 0, width: 448, height: 560 },
    { id: 'wide', x: 548, y: 0, width: 900, height: 300 },
    { id: 'tall', x: 1548, y: 0, width: 187, height: 560 },
  ];
  for (const [width, height, insets] of [
    [1152, 662, { top: 112, right: 24, bottom: 100, left: 24 }],
    [390, 608, { top: 110, right: 24, bottom: 64, left: 24 }],
    [320, 292, { top: 110, right: 24, bottom: 64, left: 24 }],
    [768, 390, { top: 112, right: 24, bottom: 140, left: 24 }],
    [320, 96, { top: 44, right: 24, bottom: 44, left: 24 }],
  ]) {
    for (const rects of [...posters.map((rect) => [rect]), posters]) {
      const camera = fitCamera(rects, width, height, insets);
      for (const rect of rects) {
        assert.ok(camera.x + rect.x * camera.zoom >= insets.left - 1e-8);
        assert.ok(
          camera.x + (rect.x + rect.width) * camera.zoom <=
            width - insets.right + 1e-8,
        );
        assert.ok(camera.y + rect.y * camera.zoom >= insets.top - 1e-8);
        assert.ok(
          camera.y + (rect.y + rect.height) * camera.zoom <=
            height - insets.bottom + 1e-8,
        );
      }
      const top = Math.min(
        ...rects.map((rect) => camera.y + rect.y * camera.zoom),
      );
      const bottom = Math.max(
        ...rects.map((rect) => camera.y + (rect.y + rect.height) * camera.zoom),
      );
      assert.ok(
        Math.abs(
          (top + bottom) / 2 - (insets.top + height - insets.bottom) / 2,
        ) < 1e-8,
      );
    }
  }
});

test('linked formats synchronize wording without changing geometry, locked text or independent posters', () => {
  let previous = addCanvas(first(), 'main', 'story', true, 'story');
  previous.canvases[1].sourceCanvasId = 'main';
  previous = addCanvas(previous, 'story', 'square', true, 'independent');
  previous = selectCanvas(previous, 'main');
  const title = previous.document.layers.find(
    (layer) => layer.role === 'title',
  );
  const next = syncCanvases({
    ...previous,
    document: editLayer(
      previous.document,
      'portrait',
      title.id,
      { text: 'A new title' },
      true,
    ),
  });
  const synced = syncLinkedCanvasText(previous, next);
  const remote = applyCanvasResult(previous, previous, () => next);
  assert.deepEqual(
    canvasesFor(remote).find((canvas) => canvas.id === 'story').document,
    canvasesFor(synced).find((canvas) => canvas.id === 'story').document,
  );
  const story = canvasesFor(synced).find((canvas) => canvas.id === 'story');
  const oldStory = canvasesFor(previous).find(
    (canvas) => canvas.id === 'story',
  );
  assert.equal(
    story.document.layers.find((layer) => layer.id === title.id).text,
    'A new title',
  );
  assert.equal(
    story.document.layers.find((layer) => layer.id === title.id).x,
    oldStory.document.layers.find((layer) => layer.id === title.id).x,
  );
  assert.notEqual(
    canvasesFor(synced)
      .find((canvas) => canvas.id === 'independent')
      .document.layers.find((layer) => layer.id === title.id).text,
    'A new title',
  );
  oldStory.document.layers.find((layer) => layer.id === title.id).locked = true;
  const locked = syncLinkedCanvasText(previous, next);
  assert.notEqual(
    canvasesFor(locked)
      .find((canvas) => canvas.id === 'story')
      .document.layers.find((layer) => layer.id === title.id).text,
    'A new title',
  );
});

test('fit all includes twelve landscape posters on a narrow phone screen', () => {
  let campaign = first();
  for (let i = 1; i < 12; i++)
    campaign = addCanvas(campaign, 'main', 'landscape', true, String(i), true);
  const rects = layoutCanvases(canvasesFor(campaign));
  const camera = fitCamera(rects, 320, 480);
  for (const rect of rects) {
    assert.ok(camera.x + rect.x * camera.zoom >= 0);
    assert.ok(camera.x + (rect.x + rect.width) * camera.zoom <= 320);
    assert.ok(camera.y + (rect.y + rect.height) * camera.zoom <= 480);
  }
});
