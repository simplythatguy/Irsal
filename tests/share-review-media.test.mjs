import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { blankCampaign } from '../lib/document.ts';
import { canvasesFor } from '../lib/canvases.ts';
import { ReadCache } from '../lib/read-cache.ts';
import {
  deferred,
  hookHost,
  loadModule,
} from './fixtures/read-state-harness.mjs';

registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/') &&
      !extname(specifier)
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const review = await import('../lib/share-review.ts');
const media = await import('../lib/share-media.ts');
const account = {
  id: 'account-a',
  name: 'Account A',
  platform: 'instagram',
  provider: 'zernio',
  status: 'active',
};

function event(id = 'event-a', count = 1) {
  const blank = blankCampaign();
  const initial = canvasesFor(blank)[0];
  const canvases = Array.from({ length: count }, (_, i) => ({
    ...initial,
    id: 'poster-' + i,
    name: 'Poster ' + i,
    format: 'portrait',
    document: {
      ...initial.document,
      layers: [
        { id: 'image-' + i, type: 'image', src: '/api/assets/image-' + i },
      ],
    },
  }));
  const campaign = {
    ...blank,
    id,
    canvases,
    document: canvases[0].document,
    activeCanvasId: canvases[0].id,
    format: 'portrait',
  };
  const selected = review.setShareAccount(
    campaign,
    account,
    true,
    'destination',
  );
  return {
    ...selected,
    destinations: selected.destinations.map((d) => ({
      ...d,
      canvasIds: canvases.map((c) => c.id),
      options: { ...d.options, postType: count > 1 ? 'carousel' : 'post' },
    })),
  };
}

function fixture(initial = event(), options = {}) {
  const host = hookHost(),
    cache = new ReadCache();
  const f = {
    host,
    cache,
    campaign: initial,
    accounts: [account],
    uploads: [],
    changes: [],
    pendingChanges: [],
    apply(update) {
      const next = update(f.campaign);
      if (next !== f.campaign) {
        f.changes.push(next);
        f.campaign = next;
        host.invalidate();
      }
    },
    change: (update) => {
      if (options.deferChanges) f.pendingChanges.push(update);
      else f.apply(update);
    },
  };
  const { useShareReviewMedia } = loadModule(
    'hooks/use-share-review-media.ts',
    {
      react: host.hooks,
      '@/lib/canvases': { canvasesFor },
      '@/lib/share-review': review,
      '@/lib/share-media': media,
      '@/components/studio/read-cache': { useReadCache: () => cache },
      '@/lib/social-client': {
        canvasFingerprint:
          options.fingerprint ??
          (async (canvas) => JSON.stringify(canvas.document)),
        socialPosterBlob: async (canvas, frame) => ({ canvas, frame }),
        uploadSocialMedia(blob, name, meta) {
          const request = { ...deferred(), blob, name, meta };
          request.complete = (id) =>
            request.resolve({
              id,
              kind: 'image',
              contentType: 'image/jpeg',
              bytes: 100,
              ...meta,
              width: blob.frame.width,
              height: blob.frame.height,
            });
          f.uploads.push(request);
          return request.promise;
        },
      },
    },
  );
  f.render = () =>
    host.render(() => useShareReviewMedia(f.campaign, f.accounts, f.change));
  f.render();
  return f;
}

test('native image retry immediately clears failure, reports preparation and coalesces repeated retry clicks', async () => {
  const f = fixture();
  assert.equal(f.host.output.preparing, true);
  await f.host.flush();
  f.uploads[0].reject(Error('Upload unavailable'));
  await f.host.flush();
  assert.equal(f.host.output.preparing, false);
  assert.equal(f.host.output.error, 'Upload unavailable');
  const retry = f.host.output.retry;
  retry();
  retry();
  f.render();
  assert.equal(f.host.output.preparing, true);
  assert.equal(f.host.output.error, '');
  retry();
  f.host.output.retry();
  await f.host.flush();
  assert.equal(f.uploads.length, 2);
  f.uploads[1].complete('retried-image');
  await f.host.flush();
  assert.equal(f.host.output.preparing, false);
  assert.equal(f.host.output.error, '');
  assert.equal(
    f.host.output.forDestination(f.campaign.destinations[0])[0].id,
    'retried-image',
  );
  assert.equal(f.campaign.shareDraft.uploads[0].id, 'retried-image');
  assert.equal(f.campaign.document.layers[0].src, '/api/assets/image-0');
  f.host.unmount();
});

test('retry cannot reactivate a failed attempt while a sibling upload is still pending', async () => {
  const f = fixture(event('event-a', 2));
  await f.host.flush();
  assert.equal(f.uploads.length, 2);
  f.uploads[0].reject(Error('First image failed'));
  await f.host.flush();
  f.host.output.retry();
  f.uploads[1].complete('shared-second-image');
  // Give the old worker a chance to finish before committing the new effect.
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.changes.length, 0);
  f.render();
  await f.host.flush();
  assert.equal(f.uploads.length, 3);
  f.uploads[2].complete('new-first-image');
  await f.host.flush();
  assert.equal(f.host.output.error, '');
  assert.equal(f.host.output.preparing, false);
  assert.deepEqual(
    f.host.output.forDestination(f.campaign.destinations[0]).map((m) => m.id),
    ['new-first-image', 'shared-second-image'],
  );
  f.host.unmount();
});

for (const outcome of ['success', 'failure']) {
  test(`late upload ${outcome} cannot settle or mutate a newly selected event`, async () => {
    const f = fixture();
    await f.host.flush();
    f.campaign = event('event-b');
    f.render();
    await f.host.flush();
    if (outcome === 'success') f.uploads[0].complete('old-event-image');
    else f.uploads[0].reject(Error('Old event failure'));
    await f.host.flush();
    assert.equal(f.host.output.preparing, true);
    assert.equal(f.host.output.error, '');
    assert.equal(f.changes.length, 0);
    assert.deepEqual(
      f.host.output.forDestination(f.campaign.destinations[0]),
      [],
    );
    f.uploads[1].complete('new-event-image');
    await f.host.flush();
    assert.deepEqual(
      f.campaign.shareDraft.uploads.map((m) => m.id),
      ['new-event-image'],
    );
    f.host.unmount();
  });
}

test('a removed destination blocks an old upload write even before the changed props commit', async () => {
  const f = fixture();
  await f.host.flush();
  f.campaign = { ...f.campaign, destinations: [] };
  f.uploads[0].complete('obsolete-image');
  await f.host.flush();
  assert.equal(f.changes.length, 0);
  assert.deepEqual(f.campaign.shareDraft.uploads, []);
  assert.equal(f.host.output.preparing, false);
  assert.deepEqual(f.host.output.forDestination({ id: 'destination' }), []);
  f.host.unmount();
});

test('same event and destination with new poster bytes rejects the older media completion', async () => {
  const f = fixture();
  await f.host.flush();
  const document = {
    ...f.campaign.document,
    layers: [
      { ...f.campaign.document.layers[0], src: '/api/assets/new-source' },
    ],
  };
  f.campaign = {
    ...f.campaign,
    document,
    canvases: f.campaign.canvases.map((canvas) => ({ ...canvas, document })),
  };
  f.render();
  await f.host.flush();
  f.uploads[1].complete('current-poster-image');
  await f.host.flush();
  f.uploads[0].complete('old-poster-image');
  await f.host.flush();
  assert.deepEqual(
    f.campaign.shareDraft.uploads.map((m) => m.id),
    ['current-poster-image'],
  );
  assert.equal(
    f.host.output.forDestination(f.campaign.destinations[0])[0].id,
    'current-poster-image',
  );
  f.host.unmount();
});

test('changing account under the same destination ID invalidates the prior attempt', async () => {
  const f = fixture();
  await f.host.flush();
  const nextAccount = { ...account, id: 'account-b' };
  f.accounts = [nextAccount];
  f.campaign = {
    ...f.campaign,
    shareDraft: { ...f.campaign.shareDraft, accountIds: ['account-b'] },
    destinations: f.campaign.destinations.map((d) => ({
      ...d,
      accountId: 'account-b',
    })),
  };
  f.render();
  await f.host.flush();
  f.uploads[0].complete('reusable-poster-bytes');
  await f.host.flush();
  // Byte preparation can be shared in the event cache; only the new scope applies it.
  assert.equal(f.uploads.length, 1);
  assert.equal(f.changes.length, 1);
  assert.equal(f.changes[0].destinations[0].accountId, 'account-b');
  assert.equal(f.host.output.preparing, false);
  f.host.unmount();
});

test('scope change during fingerprinting prevents obsolete upload submission', async () => {
  const gate = deferred();
  let calls = 0;
  const f = fixture(event(), {
    fingerprint: (canvas) =>
      ++calls === 1
        ? gate.promise
        : Promise.resolve(JSON.stringify(canvas.document)),
  });
  await f.host.flush();
  f.campaign = event('event-b');
  f.render();
  await f.host.flush();
  gate.resolve('old-fingerprint');
  await f.host.flush();
  assert.equal(f.uploads.length, 1);
  f.uploads[0].complete('current-image');
  await f.host.flush();
  assert.equal(f.campaign.id, 'event-b');
  assert.equal(f.changes.length, 1);
  f.host.unmount();
});

test('a completed current upload can commit a deferred native update and is reused on return', async () => {
  const f = fixture(event(), { deferChanges: true });
  await f.host.flush();
  f.uploads[0].complete('saved-image');
  await f.host.flush();
  assert.equal(f.host.output.preparing, false);
  assert.equal(f.pendingChanges.length, 1);
  f.apply(f.pendingChanges[0]);
  await f.host.flush();
  assert.equal(f.campaign.shareDraft.uploads[0].id, 'saved-image');
  const destination = f.campaign.destinations[0];
  f.campaign = { ...f.campaign, destinations: [] };
  f.render();
  await f.host.flush();
  f.campaign = { ...f.campaign, destinations: [destination] };
  f.render();
  await f.host.flush();
  assert.equal(f.uploads.length, 1);
  assert.equal(f.host.output.forDestination(destination)[0].id, 'saved-image');
  f.host.unmount();
});

test('unmount discards in-flight completion without changing the saved draft', async () => {
  const f = fixture();
  await f.host.flush();
  f.host.unmount();
  f.uploads[0].complete('unmounted-image');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.changes.length, 0);
  assert.deepEqual(f.campaign.shareDraft.uploads, []);
});
