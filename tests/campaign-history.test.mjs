import assert from 'node:assert/strict';
import test from 'node:test';
import { blankCampaign } from '../lib/document.ts';
import { addCanvas, canvasesFor, syncCanvases } from '../lib/canvases.ts';
import { imageDocument } from '../lib/image-design.ts';
import { syncLinkedCanvasText } from '../lib/canvas-workspace.ts';
import { reconcileEventContent } from '../lib/event-content.ts';
import { canPersistDesign } from '../lib/workspace.ts';
import { designCacheKey } from '../lib/design-cache.ts';
import { ReadCache } from '../lib/read-cache.ts';
import {
  deferred,
  hookHost,
  loadModule,
} from './fixtures/read-state-harness.mjs';

function fixture(t) {
  const host = hookHost(),
    cache = new ReadCache(),
    writes = [];
  const original = globalThis.window;
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  t.after(() => {
    host.unmount();
    globalThis.window = original;
  });
  const { useCampaign } = loadModule('hooks/use-campaign.ts', {
    react: host.hooks,
    '@/lib/document': { blankCampaign },
    '@/lib/client': {
      api: (url, init) => {
        const request = { url, body: JSON.parse(init.body), ...deferred() };
        writes.push(request);
        return request.promise;
      },
    },
    '@/lib/canvases': { syncCanvases, canvasesFor },
    '@/lib/canvas-workspace': { syncLinkedCanvasText },
    '@/lib/event-content': { reconcileEventContent },
    '@/lib/workspace': { canPersistDesign },
    '@/lib/design-cache': { designCacheKey },
    '@/components/studio/read-cache': { useReadCache: () => cache },
  });
  const f = { host, cache, writes, render: () => host.render(useCampaign) };
  f.render();
  return f;
}
const event = () =>
  syncCanvases({
    ...blankCampaign('My event', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    revision: 5,
    document: imageDocument(
      '/api/assets/cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'portrait',
    ),
    messages: [{ id: 'original', role: 'user', text: 'Original brief' }],
  });

test('native Undo and Redo preserve subsequent conversation and prune only unavailable poster links', (t) => {
  const f = fixture(t);
  f.render().load(event());
  f.render().change(
    (current) => addCanvas(current, 'main', 'square', true, 'second'),
    'force',
  );
  f.render().change(
    (current) => ({
      ...current,
      messages: [
        ...current.messages,
        {
          id: 'new-reply',
          role: 'assistant',
          text: 'Both posters are ready',
          canvasIds: ['second', 'main'],
        },
      ],
    }),
    false,
  );
  f.render().undo();
  assert.deepEqual(
    f.render().campaign.messages.map((m) => m.id),
    ['original', 'new-reply'],
  );
  assert.deepEqual(f.render().campaign.messages.at(-1).canvasIds, ['main']);
  assert.equal(f.render().campaign.revision, 5);
  f.render().redo();
  assert.equal(canvasesFor(f.render().campaign).length, 2);
  assert.deepEqual(
    f.render().campaign.messages.map((m) => m.id),
    ['original', 'new-reply'],
  );
});

test('a late save populates only its own cache and cannot adopt an event after selection changes', async (t) => {
  const f = fixture(t);
  const first = event();
  f.render().load(first);
  f.render().change((current) => ({ ...current, name: 'Saved first event' }));
  const save = f.render().save();
  const other = {
    ...event(),
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    name: 'Other event',
  };
  f.render().load(other);
  f.writes[0].resolve({ ...f.writes[0].body, revision: 6 });
  await save;
  assert.equal(f.render().campaign.id, other.id);
  assert.equal(f.render().campaign.name, other.name);
  assert.equal(f.render().campaign.revision, 5);
  assert.equal(f.render().dirty, false);
});

test('Undo and Redo keep newer composer inputs and save the preserved conversation', async (t) => {
  const f = fixture(t);
  f.render().load({ ...event(), composerDraft: 'Old draft' });
  f.render().change(
    (current) => ({ ...current, name: 'Renamed event' }),
    'force',
  );
  const attachments = [
    {
      name: 'New reference',
      url: '/api/assets/dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    },
  ];
  const imageComments = [
    {
      id: 'new-comment',
      canvasId: 'main',
      sourceKey: 'source',
      point: { x: 0.5, y: 0.5 },
      text: 'Keep this queued edit',
    },
  ];
  f.render().change(
    (current) => ({
      ...current,
      composerDraft: 'New visible draft',
      attachments,
      imageComments,
      messages: [
        ...current.messages,
        { id: 'later-user', role: 'user', text: 'Keep the title wording' },
      ],
    }),
    false,
  );
  f.render().undo();
  assert.equal(f.render().campaign.name, 'My event');
  assert.equal(f.render().campaign.composerDraft, 'New visible draft');
  assert.deepEqual(f.render().campaign.attachments, attachments);
  assert.deepEqual(f.render().campaign.imageComments, imageComments);
  f.render().change(
    (current) => ({ ...current, composerDraft: 'Newest visible draft' }),
    false,
  );
  f.render().redo();
  assert.equal(f.render().campaign.name, 'Renamed event');
  assert.equal(f.render().campaign.composerDraft, 'Newest visible draft');
  const save = f.render().save();
  assert.equal(f.writes[0].body.composerDraft, 'Newest visible draft');
  assert.deepEqual(
    f.writes[0].body.messages.map((message) => message.id),
    ['original', 'later-user'],
  );
  f.writes[0].resolve({ ...f.writes[0].body, revision: 6 });
  await save;
});

test('empty new draft stays unpersisted; first meaningful text saves once and keeps later edits', async (t) => {
  const f = fixture(t);
  f.render().change(
    (current) => ({ ...current, composerDraft: ' \n ' }),
    false,
  );
  await f.render().save();
  assert.equal(f.writes.length, 0);
  f.render().change(
    (current) => ({
      ...current,
      campaignId: event().campaignId,
      composerDraft: 'A real event',
    }),
    false,
  );
  const save = f.render().save();
  assert.equal(f.writes.length, 1);
  f.render().change(
    (current) => ({ ...current, composerDraft: 'A newer draft' }),
    false,
  );
  f.writes[0].resolve({ ...f.writes[0].body, id: event().id, revision: 1 });
  await save;
  assert.equal(f.render().campaign.id, event().id);
  assert.equal(f.render().campaign.composerDraft, 'A newer draft');
  assert.equal(f.render().dirty, true);
});
