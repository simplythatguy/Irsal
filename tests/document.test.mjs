import test from 'node:test';
import assert from 'node:assert/strict';
import { updateEvent } from '../lib/event-content.ts';
import {
  sampleCampaign,
  FORMATS,
  dimensions,
  editLayer,
  layersForFormat,
  sampleDocument,
} from '../lib/document.ts';
import { campaignSchema, validateAssets } from '../lib/validation.ts';
test('sample is a valid editable document, not a flattened poster', () => {
  const c = campaignSchema.parse(sampleCampaign());
  validateAssets(c.document);
  assert.ok(c.document.layers.filter((l) => l.type === 'text').length >= 3);
  assert.equal(c.document.layers.filter((l) => l.type === 'image').length, 1);
});
test('every standard ratio preserves title, date and venue', () => {
  const doc = sampleDocument();
  for (const f of Object.keys(FORMATS)) {
    const layers = layersForFormat(doc, f);
    for (const id of ['title', 'date', 'venue'])
      assert.equal(
        layers.find((l) => l.id === id)?.text,
        doc.layers.find((l) => l.id === id)?.text,
      );
  }
});
test('a format-only move does not alter other layouts', () => {
  const base = sampleDocument();
  const moved = editLayer(base, 'story', 'title', { x: 0.2, y: 0.3 }, false);
  assert.equal(
    layersForFormat(moved, 'story').find((l) => l.id === 'title').x,
    0.2,
  );
  assert.deepEqual(moved.layers, base.layers);
  assert.deepEqual(
    layersForFormat(moved, 'square'),
    layersForFormat(base, 'square'),
  );
});
test('global text edits propagate into existing format overrides without moving them', () => {
  let doc = editLayer(
    sampleDocument(),
    'story',
    'title',
    { x: 0.2, y: 0.3 },
    false,
  );
  doc = editLayer(doc, 'portrait', 'title', { text: 'The new title' }, true);
  assert.equal(
    layersForFormat(doc, 'story').find((l) => l.id === 'title').x,
    0.2,
  );
  for (const f of Object.keys(FORMATS))
    assert.equal(
      layersForFormat(doc, f).find((l) => l.id === 'title').text,
      'The new title',
    );
});
test('custom aspect ratios retain exact export dimensions', () => {
  const doc = {
    ...sampleDocument(),
    customSize: { width: 3840, height: 1080 },
  };
  assert.equal(dimensions(doc, 'custom').width, 3840);
  assert.equal(dimensions(doc, 'custom').height, 1080);
  assert.ok(layersForFormat(doc, 'custom').some((l) => l.id === 'title'));
});
test('script and remote asset URLs are rejected before saving', () => {
  for (const src of [
    'javascript:alert(1)',
    'https://attacker.test/track.png',
    '//attacker.test/x',
    'data:image/svg+xml,<svg onload="alert(1)"/>',
  ]) {
    const doc = sampleDocument();
    doc.layers.find((l) => l.type === 'image').src = src;
    assert.throws(() => validateAssets(doc));
  }
});
test('duplicate element IDs and unsafe geometry are rejected', () => {
  const doc = sampleDocument();
  doc.layers.push({ ...doc.layers[0] });
  assert.throws(() => validateAssets(doc));
  const c = sampleCampaign();
  c.document.layers[0].x = -1;
  assert.equal(campaignSchema.safeParse(c).success, false);
});
test('specific accounts on the same platform remain distinct destinations', () => {
  const c = sampleCampaign();
  c.destinations = ['account-a', 'account-b'].map((accountId) => ({
    id: accountId + ':post',
    accountId,
    platform: 'instagram',
    placement: 'post',
    name: accountId,
    format: 'portrait',
    caption: 'Invitation',
  }));
  assert.equal(campaignSchema.parse(c).destinations.length, 2);
});
test('event fact edits update corresponding poster text in every format', () => {
  const c = updateEvent(sampleCampaign(), {
    title: 'New event title',
    date: '25 OCTOBER 2026',
    time: '6 PM',
  });
  assert.equal(c.name, 'New event title');
  for (const f of Object.keys(FORMATS)) {
    const layers = layersForFormat(c.document, f);
    assert.equal(layers.find((l) => l.id === 'title').text, 'New event title');
    assert.equal(
      layers.find((l) => l.id === 'date').text,
      '25 OCTOBER 2026\n6 PM',
    );
  }
});
