import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleCampaign, editLayer, layersForFormat } from '../lib/document.ts';
import { campaignSchema } from '../lib/validation.ts';
import { addCanvas, selectCanvas, syncCanvases } from '../lib/canvases.ts';
import {
  reconcileEventContent,
  updateEvent,
  captionSource,
  eventFingerprint,
  captionIsStale,
  acceptCaption,
} from '../lib/event-content.ts';

function edit(campaign, id, text, format = 'portrait', all = true) {
  return reconcileEventContent(campaign, {
    ...campaign,
    document: editLayer(campaign.document, format, id, { text }, all),
  });
}
function pricedEvent() {
  const c = sampleCampaign();
  c.event.description = 'A community dinner. Tickets £20. Everyone is welcome.';
  c.document.layers.push({
    ...c.document.layers.find((l) => l.id === 'venue'),
    id: 'tickets',
    role: 'details',
    text: 'Tickets £20',
  });
  return c;
}

test('a single-ratio date edit updates event facts and invalidates every saved channel', () => {
  let c = acceptCaption(sampleCampaign(), 'instagram', 'Old date invitation');
  c = acceptCaption(c, 'tiktok', 'Old date short caption');
  c = edit(c, 'date', 'November 12, 2026\n7:30 PM', 'story', false);
  assert.equal(c.event.date, 'November 12, 2026');
  assert.equal(c.event.time, '7:30 PM');
  assert.equal(captionIsStale(c, 'instagram'), true);
  assert.equal(captionIsStale(c, 'tiktok'), true);
  assert.equal(c.captions.instagram, 'Old date invitation');
  assert.equal(
    c.document.layers.find((l) => l.id === 'date').text.includes('November'),
    false,
  );
  assert.equal(captionSource(c).event.date, 'November 12, 2026');
});

test('manual venue and organizer edits retain full addresses; registration changes replace obsolete links', () => {
  let c = sampleCampaign();
  c.event.website = 'old.example/register';
  c.event.description =
    'Meet at Garden Hall. Register at old.example/register.';
  c.document.layers.push({
    ...c.document.layers.find((l) => l.id === 'venue'),
    id: 'cta',
    role: 'cta',
    text: 'Register at old.example/register',
  });
  c = edit(c, 'venue', 'River Hall\n42 Willow Street, Bristol');
  assert.equal(c.event.venue, 'River Hall\n42 Willow Street, Bristol');
  assert.match(c.event.description, /42 Willow Street/);
  c = edit(c, 'cta', 'Reserve at new.example/tickets');
  assert.equal(c.event.website, 'new.example/tickets');
  assert.doesNotMatch(c.event.description, /old\.example/);
});

test('generic price edits are preserved as current facts, coalesced and persisted without artwork', () => {
  let c = edit(pricedEvent(), 'tickets', 'Tickets £25');
  c = edit(c, 'tickets', 'Tickets £30');
  assert.match(c.event.description, /Tickets £30/);
  assert.doesNotMatch(c.event.description, /£20|£25/);
  assert.deepEqual(c.eventUpdates, [
    { id: 'tickets', before: 'Tickets £20', after: 'Tickets £30' },
  ]);
  c = acceptCaption(c, 'instagram', 'Tickets £30. Join us.');
  const restored = campaignSchema.parse(JSON.parse(JSON.stringify(c)));
  assert.deepEqual(restored.eventUpdates, c.eventUpdates);
  assert.equal(captionIsStale(restored, 'instagram'), false);
  assert.deepEqual(Object.keys(captionSource(restored)).sort(), [
    'event',
    'eventUpdates',
  ]);
});

test('style edits, line wrapping, duplicated text and navigation never change caption facts', () => {
  const c = acceptCaption(sampleCampaign(), 'instagram', 'An invitation');
  const basis = eventFingerprint(c);
  let next = reconcileEventContent(c, {
    ...c,
    document: editLayer(
      c.document,
      'portrait',
      'title',
      { color: '#FF4500', x: 0.2 },
      true,
    ),
  });
  assert.equal(eventFingerprint(next), basis);
  next = edit(next, 'title', 'The Long\nTable');
  assert.equal(eventFingerprint(next), basis);
  const title = next.document.layers.find((l) => l.id === 'title');
  next = reconcileEventContent(next, {
    ...next,
    document: {
      ...next.document,
      layers: [...next.document.layers, { ...title, id: 'title-copy' }],
    },
  });
  assert.equal(eventFingerprint(next), basis);
  const second = addCanvas(next, 'main', 'story', false, 'second');
  next = reconcileEventContent(next, second);
  assert.equal(eventFingerprint(next), basis);
  next = reconcileEventContent(next, selectCanvas(next, 'main'));
  assert.equal(eventFingerprint(next), basis);
  assert.equal(captionIsStale(next, 'instagram'), false);
});

test('undo snapshot restores facts and freshness; deleting a layer does not delete event information', () => {
  const original = acceptCaption(pricedEvent(), 'instagram', 'Tickets £20');
  const changed = edit(original, 'tickets', 'Tickets £30');
  assert.equal(captionIsStale(changed, 'instagram'), true);
  const undo = syncCanvases(structuredClone(original));
  assert.equal(captionIsStale(undo, 'instagram'), false);
  const removed = reconcileEventContent(changed, {
    ...changed,
    document: {
      ...changed.document,
      layers: changed.document.layers.filter((l) => l.id !== 'tickets'),
    },
  });
  assert.equal(eventFingerprint(removed), eventFingerprint(changed));
});

test('event form amendments replace poster words in all sizes and remove obsolete narrative facts', () => {
  let c = sampleCampaign();
  c.event.description =
    'The Long Table at Garden Hall on October 24, 2026 at 6 PM. Everyone welcome.';
  c = updateEvent(c, {
    date: 'November 12, 2026',
    time: '7 PM',
    venue: 'River Hall',
  });
  assert.doesNotMatch(c.event.description, /October 24|6 PM|Garden Hall/);
  for (const format of ['portrait', 'square', 'story', 'print']) {
    assert.equal(
      layersForFormat(c.document, format).find((l) => l.id === 'date').text,
      'November 12, 2026\n7 PM',
    );
    assert.equal(
      layersForFormat(c.document, format).find((l) => l.id === 'venue').text,
      'River Hall',
    );
  }
});

test('a later AI edit advances an existing amendment without replacing its explicit event record', () => {
  const c = edit(pricedEvent(), 'tickets', 'Tickets £25');
  const next = reconcileEventContent(c, {
    ...c,
    event: {
      ...c.event,
      description: 'A community dinner. Tickets £30. Everyone is welcome.',
    },
    document: editLayer(
      c.document,
      'portrait',
      'tickets',
      { text: 'Tickets £30' },
      true,
    ),
  });
  assert.deepEqual(next.eventUpdates, [
    { id: 'tickets', before: 'Tickets £20', after: 'Tickets £30' },
  ]);
  assert.doesNotMatch(next.event.description, /£25/);
});

test('a refreshed channel updates matching destination copies and preserves customized ones', () => {
  let c = acceptCaption(sampleCampaign(), 'instagram', 'Old invitation');
  c.destinations = ['same', 'custom'].map((id, index) => ({
    id,
    platform: 'instagram',
    placement: 'post',
    caption: index ? 'My custom invitation' : 'Old invitation',
    captionBasis: eventFingerprint(c),
  }));
  c = edit(c, 'title', 'A new gathering');
  c = acceptCaption(c, 'instagram', 'A new gathering. Join us.');
  assert.equal(c.destinations[0].caption, c.captions.instagram);
  assert.equal(c.destinations[0].captionBasis, eventFingerprint(c));
  assert.equal(c.destinations[1].caption, 'My custom invitation');
  assert.notEqual(c.destinations[1].captionBasis, eventFingerprint(c));
});

test('locked words are not reinterpreted, and legacy captions require review once', () => {
  const c = sampleCampaign();
  c.document.layers.find((l) => l.id === 'title').locked = true;
  const next = edit(c, 'title', 'Unapproved locked edit');
  assert.equal(next.event.title, c.event.title);
  c.captions.instagram = 'A legacy caption';
  assert.equal(captionIsStale(c, 'instagram'), true);
  assert.equal(
    captionIsStale(
      acceptCaption(c, 'instagram', c.captions.instagram),
      'instagram',
    ),
    false,
  );
});
