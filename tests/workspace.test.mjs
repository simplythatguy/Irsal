import test from 'node:test';
import assert from 'node:assert/strict';
import { mapConcurrent } from '../lib/concurrency.ts';
import { directionMemory, designGuidance } from '../lib/design-guidance.ts';
import {
  campaignDestination,
  designTranscript,
  canPersistDesign,
  designTitleFromPrompt,
  eventTitleFromConversation,
  hasDraftText,
  resolvedDesignTitle,
  withSubmittedDesign,
} from '../lib/workspace.ts';
import { blankCampaign } from '../lib/document.ts';
import { api } from '../lib/client.ts';
import { studioRequestKey } from '../lib/studio-request.ts';
import { studioFixture } from './fixtures/studio-generation-harness.mjs';

test('a sent brief gets a concise subject title and sidebar row without changing event facts', () => {
  assert.equal(
    designTitleFromPrompt(
      'Create a poster for 50% off all products this summer',
    ),
    '50% Off Summer Sale',
  );
  assert.equal(
    designTitleFromPrompt(
      'make a poster explaining / advertising our company',
      'Irsal',
    ),
    'Irsal Advertisement',
  );
  assert.equal(
    designTitleFromPrompt('make a poster advertising our products', 'Irsal'),
    'Irsal Advertisement',
  );
  assert.equal(
    designTitleFromPrompt(
      'Create a bold poster for a campus coding night on Oct 24',
      'Campus',
    ),
    'Campus Coding Night',
  );
  assert.equal(
    designTitleFromPrompt(
      'Make a poster\nTitle: The Long Table\nDate: October 24',
    ),
    'The Long Table',
  );
  assert.equal(
    designTitleFromPrompt('Event: Annual Gala\nTitle: The Long Table'),
    'The Long Table',
  );
  assert.ok(
    Array.from(
      designTitleFromPrompt(
        'make a poster for our company',
        'The Long Table International Hospitality Group',
      ),
    ).length <= 37,
  );
  assert.equal(designTitleFromPrompt(' \n '), 'Untitled design');

  const draft = {
    ...blankCampaign('Untitled design', 'selected-campaign'),
    name: 'The Long Table',
    composerDraft: 'Make a poster\nTitle: The Long Table',
  };
  const index = { campaigns: [], designs: [] };
  const visible = withSubmittedDesign(index, draft);
  assert.equal(visible.designs[0].name, 'The Long Table');
  assert.equal(visible.designs[0].id, 'draft');
  assert.equal(visible.designs[0].draft, 1);
  assert.equal(draft.event.title, 'Untitled design');
  assert.deepEqual(index.designs, []);

  const saved = { ...draft, id: 'saved-design', revision: 1 };
  const refreshed = withSubmittedDesign(
    {
      ...index,
      designs: [visible.designs[0], { ...visible.designs[0], id: saved.id }],
    },
    saved,
  );
  assert.equal(
    refreshed.designs.filter((row) => row.id === saved.id).length,
    1,
  );
  assert.equal(refreshed.designs[0].id, saved.id);
});

test('event naming waits for meaningful sent context after greetings and generic help', () => {
  const draft = {
    ...blankCampaign('Untitled event', 'selected-campaign'),
    composerDraft: 'Title: This has not been sent',
    messages: [],
  };
  for (const text of ['hello', 'Can you help me plan an event?', 'Thanks!']) {
    draft.messages.push({ id: text, role: 'user', text });
    assert.equal(eventTitleFromConversation(draft, 'Campus'), 'Untitled event');
  }
  draft.messages.push({
    id: 'suggestion',
    role: 'assistant',
    text: 'Title: An unaccepted suggestion',
  });
  assert.equal(eventTitleFromConversation(draft, 'Campus'), 'Untitled event');
  draft.messages.push({
    id: 'subject',
    role: 'user',
    text: "We're planning a campus coding night on October 24.",
  });
  assert.equal(
    eventTitleFromConversation(draft, 'Campus'),
    'Campus Coding Night',
  );
  assert.equal(
    eventTitleFromConversation({ ...draft, name: 'My event name' }, 'Campus'),
    'My event name',
  );
  assert.equal(
    eventTitleFromConversation(
      { ...draft, name: 'Campus Coding Night' },
      'Campus',
    ),
    'Campus Coding Night',
  );
  assert.equal(draft.event.title, 'Untitled event');
});

test('event naming uses saved facts and sent subjects without creating titles from generic requests', () => {
  const blank = blankCampaign('Untitled event', 'selected-campaign');
  assert.equal(
    eventTitleFromConversation({
      ...blank,
      event: { ...blank.event, title: 'The Long Table' },
    }),
    'The Long Table',
  );
  for (const text of [
    'hi there',
    'How are you?',
    'What can you do?',
    'Make a poster',
    'I need an event',
    'Help me',
    'Images',
  ])
    assert.equal(
      eventTitleFromConversation(
        {
          ...blank,
          messages: [{ id: 'user', role: 'user', text }],
        },
        'Campus',
      ),
      'Untitled event',
      text,
    );
  for (const [text, expected] of [
    ['Can you help me plan a campus coding night?', 'Campus Coding Night'],
    ["I'm organizing a charity gala on October 24", 'Charity Gala'],
    ['I want to host a community dinner', 'Community Dinner'],
    ['I need help planning a campus coding night', 'Campus Coding Night'],
    ["Let's plan a campus coding night", 'Campus Coding Night'],
    ['Hi I want to plan a campus coding night', 'Campus Coding Night'],
    [
      'Hello! Create a poster for a campus coding night on October 24',
      'Campus Coding Night',
    ],
    ['Make a poster advertising our products', 'Campus Advertisement'],
    ['Title: The Long Table', 'The Long Table'],
  ])
    assert.equal(
      eventTitleFromConversation(
        {
          ...blank,
          messages: [{ id: 'user', role: 'user', text }],
        },
        'Campus',
      ),
      expected,
      text,
    );
});

test('the real Chat append saves a later event subject and retains a manual name', async () => {
  const fixture = studioFixture(
    blankCampaign('Untitled event', 'organization'),
  );
  for (const [index, text] of [
    'hello',
    'Can you help me plan an event?',
    "We're planning a campus coding night on October 24.",
  ].entries()) {
    await fixture.scope.agentOptions.appendMessages([
      { id: 'user-' + index, role: 'user', text },
    ]);
    assert.equal(
      fixture.saved.at(-1).name,
      index < 2 ? 'Untitled event' : 'Campus Coding Night',
    );
  }
  fixture.scope.change((event) => ({ ...event, name: 'My chosen name' }));
  await fixture.scope.agentOptions.appendMessages([
    { id: 'later', role: 'user', text: 'Title: A different suggestion' },
  ]);
  assert.equal(fixture.saved.at(-1).name, 'My chosen name');
});

test('generic planning openers leave room for a later sent event title', async (t) => {
  for (const opener of [
    'I need help planning an event',
    "Let's plan an event",
    'Hi I want to plan an event',
  ])
    await t.test(opener, async () => {
      const fixture = studioFixture(
        blankCampaign('Untitled event', 'organization'),
      );
      await fixture.scope.agentOptions.appendMessages([
        { id: 'opener', role: 'user', text: opener },
      ]);
      assert.equal(fixture.saved.at(-1).name, 'Untitled event');
      await fixture.scope.agentOptions.appendMessages([
        { id: 'subject', role: 'user', text: 'Title: Campus Coding Night' },
      ]);
      assert.equal(fixture.saved.at(-1).name, 'Campus Coding Night');
    });
});

test('poster completion keeps an immediate title or user rename', () => {
  assert.equal(
    resolvedDesignTitle('Untitled event', 'Untitled event', 'The Long Table'),
    'The Long Table',
  );
  assert.equal(
    resolvedDesignTitle(
      'Irsal Advertisement',
      'Irsal Advertisement',
      'The Future of Work Starts Here',
    ),
    'Irsal Advertisement',
  );
  assert.equal(
    resolvedDesignTitle('My title', 'Irsal Advertisement', 'New event title'),
    'My title',
  );
  assert.equal(
    resolvedDesignTitle('Untitled design', 'Untitled design', 'The Long Table'),
    'The Long Table',
  );
  assert.equal(
    resolvedDesignTitle('New design', 'New design', 'The Long Table'),
    'The Long Table',
  );
  assert.equal(
    resolvedDesignTitle('Untitled event', 'Untitled event', 'Untitled design'),
    'Untitled event',
  );
});

test('a draft save does not stale the in-flight prompt check', () => {
  const draft = {
    ...blankCampaign('Untitled design', 'selected-campaign'),
    composerDraft: 'A community gathering',
  };
  const saved = { ...draft, id: 'saved-design', revision: 1 };
  assert.notEqual(studioRequestKey(draft), studioRequestKey(saved));
  assert.equal(
    studioRequestKey(draft, undefined, 'session:1'),
    studioRequestKey(saved, undefined, 'session:1'),
  );
});

test('an empty composer, whitespace, settings and reference uploads do not create a draft', () => {
  const blank = blankCampaign('Untitled design', 'selected-campaign');
  assert.equal(canPersistDesign(blank), false);
  const whitespace = {
    ...blank,
    composerDraft: ' \n\t ',
    canvasFormat: 'square',
    attachments: [{ url: '/api/assets/reference', name: 'Reference' }],
  };
  assert.equal(hasDraftText(whitespace), false);
  assert.equal(canPersistDesign(whitespace), false);
  const typed = { ...blank, composerDraft: 'Q' };
  assert.equal(canPersistDesign(typed), true);
  assert.equal(canPersistDesign({ ...typed, composerDraft: '' }), false);
});

test('submitting a prompt and clearing an existing composer preserve real design work', () => {
  const blank = blankCampaign('Untitled design', 'selected-campaign');
  assert.equal(
    canPersistDesign({ ...blank, brief: 'Quran Buddies', composerDraft: '' }),
    true,
  );
  assert.equal(
    canPersistDesign({ ...blank, revision: 1, composerDraft: '' }),
    true,
  );
  const manual = {
    ...blank,
    document: {
      ...blank.document,
      layers: [{ id: 'art', type: 'shape', role: 'artwork' }],
    },
  };
  assert.equal(canPersistDesign(manual), true);
});

test('unassigned new designs cannot autosave, while existing unassigned work stays recoverable', () => {
  const draft = { ...blankCampaign(), composerDraft: 'A community gathering' };
  assert.equal(canPersistDesign(draft), false);
  assert.equal(
    canPersistDesign({ ...draft, campaignId: 'selected-campaign' }),
    true,
  );
  assert.equal(canPersistDesign({ ...draft, revision: 1 }), true);
});
import {
  canvasesFor,
  addCanvas,
  selectCanvas,
  syncCanvases,
  removeCanvas,
  reorderLayer,
} from '../lib/canvases.ts';

test('canvas duplication, switching, and deleting preserve independent edits and dimensions', () => {
  const original = blankCampaign('Independent canvases');
  original.document.layers = [
    {
      id: 'title',
      name: 'Title',
      type: 'text',
      role: 'title',
      x: 0.1,
      y: 0.1,
      width: 0.8,
      height: 0.2,
      text: 'Original',
      color: '#111111',
    },
  ];
  let design = addCanvas(original, 'main', 'story', true, 'copy');
  design = syncCanvases({
    ...design,
    document: {
      ...design.document,
      layers: design.document.layers.map((layer) => ({
        ...layer,
        text: 'Independent copy',
      })),
    },
  });
  design = selectCanvas(design, 'main');
  assert.equal(design.document.layers[0].text, 'Original');
  assert.equal(design.canvasFormat, 'portrait');
  design = selectCanvas(design, 'copy');
  assert.equal(design.document.layers[0].text, 'Independent copy');
  assert.equal(design.canvasFormat, 'story');
  assert.equal(original.document.layers[0].text, 'Original');
  design = addCanvas(design, 'main', 'square', false, 'blank');
  assert.deepEqual(
    canvasesFor(design).map((canvas) => canvas.id),
    ['main', 'blank', 'copy'],
  );
  assert.equal(design.document.layers.length, 0);
  design = removeCanvas(design, 'blank');
  assert.equal(design.activeCanvasId, 'copy');
  assert.equal(design.document.layers[0].text, 'Independent copy');
  design = removeCanvas(design, 'main');
  assert.throws(() => removeCanvas(design, 'copy'), /at least one/);
  assert.equal(canvasesFor(design).length, 1);
});

test('layer reordering changes paint order only for the selected canvas format', () => {
  const document = blankCampaign().document;
  document.layers = ['a', 'b', 'c'].map((id) => ({
    id,
    role: 'decoration',
    type: 'rect',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    color: '#111111',
    name: id,
  }));
  const reordered = reorderLayer(document, 'portrait', 'a', 2);
  assert.deepEqual(
    reordered.overrides.portrait.map((layer) => layer.id),
    ['b', 'c', 'a'],
  );
  assert.deepEqual(
    document.layers.map((layer) => layer.id),
    ['a', 'b', 'c'],
  );
  assert.equal(reordered.overrides.story, undefined);
  assert.equal(reorderLayer(document, 'portrait', 'missing', 1), document);
});

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('new designs follow the selected campaign even while a different canvas is open', () => {
  const groups = [
    { id: 'spring', archived: false },
    { id: 'summer', archived: false },
    { id: 'old', archived: true },
  ];
  assert.equal(campaignDestination(groups, 'summer', 'spring'), 'summer');
  assert.equal(campaignDestination(groups, null, 'spring'), 'spring');
  assert.equal(campaignDestination(groups, undefined, 'spring'), 'spring');
  assert.equal(campaignDestination(groups, 'old', 'spring'), 'spring');
  assert.equal(campaignDestination(groups, 'missing', 'spring'), 'spring');
});

test('campaign restoration falls back to recent design activity and prompts only without active campaigns', () => {
  const groups = [
    { id: 'pinned', pinned: true, archived: false, updatedAt: '2026-09-01' },
    { id: 'newest', archived: false, updatedAt: '2026-09-19' },
    { id: 'last-used', archived: false, updatedAt: '2026-09-10' },
    { id: 'archived', archived: true, updatedAt: '2026-09-20' },
  ];
  const designs = [
    { campaignId: 'archived', updated_at: '2026-09-20' },
    { campaignId: null, updated_at: '2026-09-19' },
    { campaignId: 'last-used', updated_at: '2026-09-18' },
  ];
  for (const selection of [undefined, null, 'missing', 'archived']) {
    assert.equal(
      campaignDestination(groups, selection, null, designs),
      'last-used',
    );
    assert.equal(campaignDestination(groups, selection), 'newest');
  }
  assert.equal(campaignDestination(groups, 'pinned', null, designs), 'pinned');
  assert.equal(campaignDestination([], 'last-used', null, designs), null);
  assert.equal(
    campaignDestination([groups[3]], 'archived', null, designs),
    null,
  );
});

test('plain-text framework errors become useful upload errors', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response('Payload Too Large', { status: 413 });
    await assert.rejects(api('/api/assets'), /smaller than 10 MB/);
  } finally {
    globalThis.fetch = original;
  }
});

test('a free generation slot starts the next format without waiting for its slow sibling', async () => {
  const gates = [deferred(), deferred(), deferred()];
  const started = [];
  let active = 0,
    maxActive = 0;
  const result = mapConcurrent([0, 1, 2], 2, async (index) => {
    started.push(index);
    active++;
    maxActive = Math.max(maxActive, active);
    await gates[index].promise;
    active--;
    return 'format-' + index;
  });
  assert.deepEqual(started, [0, 1]);
  gates[1].resolve();
  await flush();
  assert.deepEqual(started, [0, 1, 2]);
  gates[2].resolve();
  gates[0].resolve();
  assert.deepEqual(await result, ['format-0', 'format-1', 'format-2']);
  assert.equal(maxActive, 2);
});

test('a failed format stops new work and allows in-flight work to finish safely', async () => {
  const gates = [deferred(), deferred()];
  const started = [];
  let settled = false;
  const result = mapConcurrent([0, 1, 2], 2, async (index) => {
    started.push(index);
    await gates[index].promise;
    return index;
  });
  const observed = result.then(
    () => {
      settled = true;
    },
    (error) => {
      settled = true;
      return error;
    },
  );
  gates[0].reject(new Error('Provider failed'));
  await flush();
  assert.equal(settled, false);
  assert.deepEqual(started, [0, 1]);
  gates[1].resolve();
  assert.match((await observed).message, /Provider failed/);
});

test('campaign identity informs continuity while unrelated concepts inform variety', () => {
  const row = (id, group_id, concept) => ({
    id,
    group_id,
    direction: JSON.stringify({
      concept,
      visualStyle: 'photography',
      palette: ['#101010'],
    }),
  });
  const memory = directionMemory(
    [
      row('a', 'group', 'Shared voice'),
      row('b', 'other', 'Different premise'),
      { id: 'c', group_id: null, direction: 'bad JSON' },
    ],
    'group',
  );
  assert.deepEqual(
    memory.series.map((x) => x.concept),
    ['Shared voice'],
  );
  assert.deepEqual(
    memory.unrelated.map((x) => x.concept),
    ['Different premise'],
  );
  assert.deepEqual(directionMemory([], null), { series: [], unrelated: [] });
  assert.ok(designGuidance('direction').length >= 4);
  assert.ok(
    designGuidance('composition', 'Bilingual Arabic and English').length >
      designGuidance('composition').length,
  );
});

test('designs in a campaign have independent canvases, messages and drafts', () => {
  const first = blankCampaign('First', 'group');
  const second = blankCampaign('Second', 'group');
  first.document.layers.push({
    id: 'one',
    type: 'text',
    text: 'First',
    name: 'Title',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  first.messages = designTranscript(first.messages, {
    id: 'message',
    role: 'user',
    text: 'A new direction',
  });
  first.composerDraft = 'Unsent refinement';
  assert.deepEqual(second.document.layers, []);
  assert.deepEqual(second.messages, []);
  assert.equal(second.composerDraft, undefined);
  assert.equal(second.campaignId, first.campaignId);
});

test('long design conversations remain within the saved payload budget', () => {
  const messages = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    role: 'user',
    text: 'x'.repeat(10000),
  }));
  const transcript = designTranscript(messages, {
    id: 'last',
    role: 'assistant',
    text: 'Latest answer',
  });
  assert.ok(transcript.reduce((n, m) => n + m.text.length, 0) <= 120000);
  assert.equal(transcript.at(-1).id, 'last');
  assert.equal(messages.length, 100);
});
