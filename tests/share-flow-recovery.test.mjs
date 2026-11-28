import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import {
  deferred,
  hookHost,
  loadModule,
  ui,
  textOf,
  button,
} from './fixtures/read-state-harness.mjs';

registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier.startsWith('.') &&
        !context.parentURL?.includes('/node_modules/') &&
        !extname(specifier)
        ? specifier + '.ts'
        : specifier,
      context,
    );
  },
});
const documentModel = await import('../lib/document.ts');
const { blankCampaign } = await import('../lib/document.ts');
const canvases = await import('../lib/canvases.ts');
const content = await import('../lib/event-content.ts');
const social = await import('../lib/social-contract.ts');
const postLinks = await import('../lib/social-post-links.ts');
const connectReturn = await import('../lib/social-connect-return.ts');
const review = await import('../lib/share-review.ts');
const outcome = await import('../lib/share-review-outcome.ts');
const choices = await import('../lib/share-account-choice.ts');
const preparation = await import('../lib/share-preparation.ts');
const inference = await import('../lib/share-carousel-inference.ts');
const { canvasFingerprint } = await import('../lib/social-client.ts');
const { ReadCache } = await import('../lib/read-cache.ts');
const { initializeCachedRead } = await import('../lib/cached-read-state.ts');

// Execute the entire production ShareFlow, its actual useCachedRead, and its
// session cache. Native DOM/media/provider boundaries are offline substitutes.
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return tree && typeof tree === 'object'
    ? [tree, ...nodes(tree.props?.children)]
    : [];
}
function control(tree, label) {
  const found = nodes(tree).find(
    (node) => node.props?.['aria-label'] === label,
  );
  assert.ok(found, 'native control exists: ' + label);
  return found;
}
function component(tree, name) {
  const found = nodes(tree).find((node) => node.type === name);
  assert.ok(found, 'native child exists: ' + name);
  return found.props;
}
const account = {
  id: 'owned-account',
  name: 'Library',
  platform: 'instagram',
  provider: 'zernio',
  profileId: 'profile',
  groupId: 'group',
  placementId: null,
  status: 'active',
};

async function fixture(t, { receipts = [] } = {}) {
  const host = hookHost(),
    cache = new ReadCache(),
    timers = new Map();
  t.after(() => host.unmount());
  const storage = new Map(),
    requests = [],
    events = new EventTarget();
  let timerId = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('Real transport forbidden');
  });
  t.mock.method(Date, 'now', () => Date.parse('2026-10-04T20:00:00Z'));
  t.mock.method(globalThis, 'setInterval', (callback, ms) => {
    timers.set(++timerId, { callback, ms });
    return timerId;
  });
  t.mock.method(globalThis, 'clearInterval', (id) => timers.delete(id));
  for (const [key, value] of Object.entries({
    window: Object.assign(events, { matchMedia: () => ({ matches: true }) }),
    document: { visibilityState: 'visible', querySelector: () => null },
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
    t.after(() =>
      previous
        ? Object.defineProperty(globalThis, key, previous)
        : delete globalThis[key],
    );
  }
  const blank = blankCampaign('Workshop', crypto.randomUUID());
  const canvas = {
    ...canvases.canvasesFor(blank)[0],
    id: 'poster',
    name: 'Invitation',
    format: 'square',
    document: {
      ...blank.document,
      layers: [
        {
          id: 'image',
          type: 'image',
          name: 'Poster',
          src: '/api/assets/owned',
        },
      ],
    },
  };
  let campaign = review.setShareAccount(
    {
      ...blank,
      id: crypto.randomUUID(),
      revision: 1,
      campaignId: crypto.randomUUID(),
      canvases: [canvas],
      activeCanvasId: canvas.id,
      document: canvas.document,
      canvasFormat: canvas.format,
      event: { ...blank.event, title: 'Workshop' },
    },
    account,
    true,
  );
  campaign = {
    ...campaign,
    destinations: campaign.destinations.map((d) => ({
      ...d,
      caption: 'Library workshop.',
      captionBasis: content.eventFingerprint(campaign),
      options: {
        ...d.options,
        captionScope: review.shareCaptionScope(campaign, d),
      },
    })),
  };
  const asset = {
    id: crypto.randomUUID(),
    kind: 'image',
    contentType: 'image/jpeg',
    bytes: 1000,
    name: 'Invitation',
    canvasId: canvas.id,
    width: 1080,
    height: 1080,
    sourceFingerprint: await canvasFingerprint(canvas),
    presentation: 'feed',
  };
  campaign.shareDraft.uploads = [asset];
  const f = {
    host,
    cache,
    timers,
    storage,
    requests,
    params: new URLSearchParams('step=2'),
    campaign,
    asset,
    props: null,
    saveGate: null,
    postError: null,
    postGate: null,
    receiptPage: { deliveries: receipts },
    readGate: null,
    readError: null,
    saves: 0,
    changes: [],
    render() {
      return host.render(() => ShareFlow(f.props));
    },
    edit(update) {
      f.campaign = update(f.campaign);
      f.props.campaign = f.campaign;
      f.render();
    },
    click(label) {
      const button = control(host.output, label);
      assert.equal(!!button.props.disabled, false, label + ' enabled');
      button.props.onClick();
    },
    posts: () => requests.filter((r) => r.method === 'POST'),
    reads: () =>
      requests.filter(
        (r) => r.method === 'GET' && r.url.startsWith('/api/publish?'),
      ),
    pageReads: () =>
      requests.filter((r) => r.method === 'GET' && r.url.startsWith('/api/events/')),
  };
  const api = async (url, init = {}) => {
    const call = { url, method: init.method ?? 'GET', body: init.body };
    requests.push(call);
    if (call.method === 'GET' && url.startsWith('/api/events/'))
      return { eventId: f.campaign.id, state: 'draft', slug: null };
    if (call.method === 'GET' && url.startsWith('/api/publish?')) {
      if (f.readGate) await f.readGate.promise;
      if (f.readError) throw f.readError;
      return structuredClone(f.receiptPage);
    }
    assert.equal(url, '/api/publish');
    assert.equal(call.method, 'POST');
    if (f.postGate) await f.postGate.promise;
    if (f.postError) throw f.postError;
    const request = JSON.parse(call.body);
    return {
      requestId: request.requestId,
      deliveries: request.targets.map((target) => ({
        id: 'receipt-' + target.id,
        designId: request.designId,
        account,
        status: request.schedules[0].at ? 'scheduled' : 'queued',
        createdAt: '2026-10-04T20:00:00Z',
        updatedAt: '2026-10-04T20:00:00Z',
        ...target,
      })),
    };
  };
  const noSideEffect = () => {
    throw Error('Unexpected side effect');
  };
  const dependencies = {
    ...ui,
    react: {
      ...host.hooks,
      useLayoutEffect: (...args) => host.hooks.useEffect(...args),
    },
    'react-dom': { createPortal: (node) => node },
    '@/lib/client': { api },
    '@/lib/cached-read-state': { initializeCachedRead },
    './read-cache': { useReadCache: () => cache },
    '@/components/studio/read-cache': { useReadCache: () => cache },
    '@/hooks/use-studio-location': {
      useStudioLocation: () => ({ params: f.params }),
      openStudioHash: noSideEffect,
    },
    '@/lib/studio-navigation': {
      studioNavigationHref: (destination, { eventId }) => `#event/${eventId}/${destination}`,
    },
    '@/hooks/use-share-review-media': {
      useShareReviewMedia: () => ({
        preparing: false,
        error: '',
        forDestination: () => [asset],
      }),
    },
    '@/lib/share-account-choice': choices,
    '@/lib/share-preparation': preparation,
    '@/lib/share-carousel-inference': inference,
    '@/lib/share-review': review,
    '@/lib/share-review-outcome': outcome,
    './social-feedback.module.css': { default: {} },
    '@/lib/canvases': canvases,
    '@/lib/document': documentModel,
    '@/lib/event-content': content,
    '@/lib/social-contract': social,
    '@/lib/social-post-links': postLinks,
    '@/lib/social-connect-return': connectReturn,
    '@/lib/social-client': {
      canvasFingerprint,
      copyPoster: noSideEffect,
      socialPosterBlob: noSideEffect,
    },
    '@/lib/export': { download: noSideEffect, exportPng: noSideEffect },
    '@/lib/notifications': { toast: { error: noSideEffect } },
    '@/components/loading-indicator': { LoadingIndicator: 'LoadingIndicator' },
    '@/components/ui/textarea': { Textarea: 'Textarea' },
    '@/components/ui/tabs': Object.fromEntries(
      ['Tabs', 'TabsList', 'TabsTrigger', 'TabsContent'].map((n) => [n, n]),
    ),
    '@/components/ui/tooltip': Object.fromEntries(
      ['Tooltip', 'TooltipContent', 'TooltipTrigger'].map((n) => [n, n]),
    ),
    './event-outreach': {
      useCopyLink: () => ({ copied: false, copy: noSideEffect, label: 'Copy link' }),
    },
  };
  for (const [path, names] of Object.entries({
    './social-accounts': ['ConnectionDialog'],
    './social-activity': ['SocialActivity'],
    './poster': ['Poster'],
    './social-preview': ['SharePreview'],
    './share-account-avatar': ['ShareAccountAvatar'],
    './social-platform-icon': ['SocialPlatformIcon'],
    './share-audio-picker': ['ShareAudioPicker'],
    './share-post-options': ['SharePostOptions'],
    './share-poster-dialog': ['SharePosterDialog'],
    './share-schedule-dialog': ['ShareScheduleDialog'],
    './share-receipts': ['ShareReceipts'],
    './carousel-groups-dialog': ['CarouselGroupsDialog'],
  }))
    dependencies[path] = Object.fromEntries(names.map((n) => [n, n]));
  dependencies['@/hooks/use-cached-read'] = loadModule(
    'hooks/use-cached-read.ts',
    dependencies,
  );
  const { ShareFlow } = loadModule(
    'components/studio/social-share.tsx',
    dependencies,
    ['ShareFlow'],
  );
  f.props = {
    campaign: f.campaign,
    accounts: [account],
    services: { publishing: true },
    generatingDesign: false,
    accountChoice: {
      status: 'resolved',
      eventId: campaign.id,
      organizationId: campaign.campaignId,
      accountIds: null,
      source: 'unset',
      refreshing: false,
      error: '',
    },
    onChange(update) {
      const next = update(f.campaign);
      if (next !== f.campaign) {
        f.changes.push(next);
        f.campaign = next;
        f.props.campaign = next;
        host.invalidate();
      }
    },
    async onSave() {
      f.saves++;
      if (f.saveGate) await f.saveGate.promise;
      return { ...f.campaign, revision: f.campaign.revision + 1 };
    },
    onActivityCreated() {},
    onReviewIntent() {},
  };
  f.render();
  await host.flush();
  return f;
}

test('native Share uses one initial exact-event receipt GET; stable renders never create polling', async (t) => {
  const f = await fixture(t);
  assert.equal(f.reads().length, 1);
  assert.equal(
    f.reads()[0].url,
    `/api/publish?design=${f.campaign.id}&limit=100`,
  );
  for (let i = 0; i < 20; i++) {
    f.render();
    await f.host.flush();
  }
  assert.equal(f.reads().length, 1);
  assert.deepEqual(
    f.pageReads().map((r) => r.url),
    [`/api/events/${f.campaign.id}/registration`],
  );
  assert.equal(f.timers.size, 0);
  assert.equal(f.posts().length, 0);
});

test('native receipt polling is ten-second GET-only work, coalesces in flight, and keeps known receipts on failure', async (t) => {
  const pending = {
    id: 'pending',
    status: 'queued',
    createdAt: '2026-10-04',
    updatedAt: '2026-10-04',
    account,
  };
  const f = await fixture(t, { receipts: [pending] });
  assert.deepEqual(
    [...f.timers.values()].map((timer) => timer.ms),
    [10_000],
  );
  for (let i = 0; i < 10; i++) f.render();
  assert.equal(f.reads().length, 1);
  f.readGate = deferred();
  const tick = [...f.timers.values()][0].callback;
  tick();
  tick();
  await f.host.flush();
  assert.equal(f.reads().length, 2);
  f.readError = Error('Receipt refresh unavailable');
  f.readGate.resolve();
  await f.host.flush();
  assert.deepEqual(
    [...f.timers.values()].map((timer) => timer.ms),
    [10_000],
    'a failed refresh keeps the known pending receipt, so polling continues',
  );
  assert.equal(f.posts().length, 0);
  f.readError = null;
  f.receiptPage = { deliveries: [{ ...pending, status: 'published', updatedAt: '2026-10-05' }] };
  [...f.timers.values()][0].callback();
  await f.host.flush();
  assert.equal(f.timers.size, 0);
});

test('native Share and Schedule coalesce repeated acceptance and persist one current-post request', async (t) => {
  const f = await fixture(t);
  f.postGate = deferred();
  f.click('Share this post');
  f.click('Share this post');
  await f.host.flush();
  assert.equal(
    f.posts().length,
    1,
    JSON.stringify(
      nodes(f.host.output).filter((n) => n.props?.role === 'alert'),
    ),
  );
  const request = JSON.parse(f.posts()[0].body);
  assert.equal(request.targets.length, 1);
  assert.equal(request.targets[0].id, f.campaign.destinations[0].id);
  assert.equal(request.sourceRevision, 2);
  assert.equal(f.storage.get('irsal-send:' + f.campaign.id), f.posts()[0].body);
  f.postGate.resolve();
  await f.host.flush();
  assert.equal(f.storage.size, 0);
  assert.equal(component(f.host.output, 'ShareReceipts').deliveries.length, 1);
});

for (const change of [
  'poster bytes',
  'event facts',
  'destination removed',
  'account excluded',
  'account connection changed',
  'component unmounted',
]) {
  test(`native submit rejects ${change} while its source save is pending`, async (t) => {
    const f = await fixture(t);
    f.saveGate = deferred();
    f.click('Share this post');
    await f.host.flush();
    if (change === 'poster bytes')
      f.edit((c) => {
        const doc = {
          ...c.document,
          layers: [{ ...c.document.layers[0], src: '/api/assets/new-image' }],
        };
        return {
          ...c,
          document: doc,
          canvases: c.canvases.map((p) => ({ ...p, document: doc })),
        };
      });
    if (change === 'event facts')
      f.edit((c) => ({
        ...c,
        event: { ...c.event, title: 'Different event wording' },
      }));
    if (change === 'destination removed')
      f.edit((c) => ({
        ...c,
        destinations: c.destinations.map((d) => ({ ...d, enabled: false })),
      }));
    if (change === 'account excluded') {
      f.props.accountChoice = { ...f.props.accountChoice, accountIds: [] };
      f.render();
    }
    if (change === 'account connection changed') {
      f.props.accounts = [
        { ...account, profileId: 'other-profile', status: 'inactive' },
      ];
      f.render();
    }
    if (change === 'component unmounted') f.host.unmount();
    f.saveGate.resolve();
    await f.host.flush();
    assert.equal(
      f.posts().length,
      0,
      'no publication POST after review changed',
    );
    assert.equal(
      f.storage.size,
      0,
      'obsolete review never becomes a pending operation',
    );
  });
}

test('removing the final unsent draft reports no send even with old published receipts', async (t) => {
  const f = await fixture(t, {
    receipts: [
      {
        id: 'historical',
        status: 'published',
        account,
        createdAt: '2026-10-01',
        updatedAt: '2026-10-01',
      },
    ],
  });
  f.click('Remove this account and post type');
  await f.host.flush();
  assert.match(textOf(f.host.output), /No posts sent/);
  assert.doesNotMatch(textOf(f.host.output), /\d posts? sent|Live on every account/);
  assert.equal(f.posts().length, 0);
});

test('completion updates only receipts accepted in this review across queued, confirmed and failed states', async (t) => {
  const f = await fixture(t, {
    receipts: [
      {
        id: 'historical',
        status: 'published',
        account,
        createdAt: '2026-10-01',
        updatedAt: '2026-10-01',
      },
    ],
  });
  f.click('Share this post');
  await f.host.flush();
  const result = component(f.host.output, 'ShareReceipts').deliveries.find(
    (receipt) => receipt.id !== 'historical',
  );
  const status = () =>
    textOf(
      nodes(f.host.output).find(
        (node) => node.props?.className === 'share-result-status',
      ),
    );
  const marks = () =>
    nodes(f.host.output)
      .filter((node) => node.type === 'ShareReceipts')
      .flatMap((node) => node.props.deliveries.map((d) => d.status));
  const title = () =>
    textOf(nodes(f.host.output).find((node) => node.type === 'h2'));
  assert.equal(title(), 'Sending 1 post', 'no success title while the receipt spins');
  assert.match(status(), /^Going live on /);
  assert.deepEqual(marks(), ['queued']);
  component(f.host.output, 'ShareReceipts').onUpdate({
    ...result,
    status: 'published',
    updatedAt: '2026-10-05',
  });
  await f.host.flush();
  assert.equal(title(), '1\u00a0post live.');
  assert.equal(status(), 'Live on every account.');
  assert.deepEqual(marks(), ['published']);
  component(f.host.output, 'ShareReceipts').onUpdate({
    ...result,
    status: 'failed',
    updatedAt: '2026-10-06',
  });
  await f.host.flush();
  assert.equal(title(), '1 post failed.');
  assert.equal(status(), '1 failed');
  assert.deepEqual(marks(), ['failed']);
  component(f.host.output, 'ShareReceipts').onUpdate({
    ...result,
    status: 'unconfirmed',
    updatedAt: '2026-10-07',
  });
  await f.host.flush();
  assert.equal(title(), 'Checking 1 post');
  assert.equal(status(), 'Checking delivery');
  assert.deepEqual(marks(), ['unconfirmed']);
});

test('a new draft review after completion cannot inherit the preceding review success', async (t) => {
  const f = await fixture(t);
  f.click('Share this post');
  await f.host.flush();
  const receipt = component(f.host.output, 'ShareReceipts').deliveries[0];
  component(f.host.output, 'ShareReceipts').onUpdate({
    ...receipt,
    status: 'published',
    updatedAt: '2026-10-05',
  });
  await f.host.flush();
  f.edit((campaign) => review.setShareAccount(campaign, account, true));
  await f.host.flush();
  f.click('Remove this account and post type');
  await f.host.flush();
  assert.match(textOf(f.host.output), /No posts sent/);
  assert.doesNotMatch(textOf(f.host.output), /Live on every account/);
});

test('touch reveals duplicate platform identity before selecting, while cancel and changed eligibility stay harmless', async (t) => {
  const f = await fixture(t);
  const other = {
    ...account,
    id: 'other-owned',
    name: 'Festival',
    username: '@festival',
  };
  f.props.accounts = [account, other];
  f.params.set('step', '0');
  f.render();
  const trigger = () =>
    nodes(f.host.output).find(
      (node) => node.props?.render?.props?.['data-account-choice'] === other.id,
    ).props.render;
  const before = f.campaign.shareDraft.accountIds.slice();
  trigger().props.onPointerDown({ pointerType: 'touch' });
  trigger().props.onClick({ currentTarget: { id: 'festival-circle' } });
  await f.host.flush();
  assert.deepEqual(f.campaign.shareDraft.accountIds, before);
  assert.match(textOf(f.host.output), /Festival.*@festival/s);
  button(f.host.output, 'Cancel').props.onClick();
  await f.host.flush();
  assert.deepEqual(f.campaign.shareDraft.accountIds, before);
  trigger().props.onPointerDown({ pointerType: 'touch' });
  trigger().props.onClick({ currentTarget: { id: 'festival-circle' } });
  await f.host.flush();
  button(f.host.output, 'Select account').props.onClick();
  await f.host.flush();
  assert.deepEqual(f.campaign.shareDraft.accountIds, [account.id, other.id]);
  assert.equal(f.posts().length, 0);
  assert.equal(
    nodes(f.host.output).find(
      (node) =>
        node.type === 'Dialog' && textOf(node).includes('Sharing account'),
    ).props.open,
    false,
  );
});

test('an account removed from exact defaults during identity disclosure cannot be selected', async (t) => {
  const f = await fixture(t);
  const other = { ...account, id: 'other-owned', name: 'Festival' };
  f.props.accounts = [account, other];
  f.params.set('step', '0');
  f.render();
  const trigger = nodes(f.host.output).find(
    (node) => node.props?.render?.props?.['data-account-choice'] === other.id,
  ).props.render;
  trigger.props.onPointerDown({ pointerType: 'touch' });
  trigger.props.onClick({ currentTarget: {} });
  await f.host.flush();
  f.props.accountChoice = {
    ...f.props.accountChoice,
    accountIds: [account.id],
  };
  f.render();
  await f.host.flush();
  assert.equal(
    nodes(f.host.output).some(
      (node) => node.type === 'Button' && textOf(node) === 'Select account',
    ),
    false,
  );
  assert.deepEqual(f.campaign.shareDraft.accountIds, [account.id]);
  assert.equal(f.posts().length, 0);
});
