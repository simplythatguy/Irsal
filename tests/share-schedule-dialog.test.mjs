import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import {
  deferred,
  hookHost,
  loadModule,
  textOf,
  ui,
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
const { imageDocument } = await import('../lib/image-design.ts');
const { canvasesFor, eventPosterCanvas } = await import('../lib/canvases.ts');
const { ReadCache } = await import('../lib/read-cache.ts');
const content = await import('../lib/event-content.ts');
const contract = await import('../lib/social-contract.ts');
const postLinks = await import('../lib/social-post-links.ts');
const connectReturn = await import('../lib/social-connect-return.ts');
const review = await import('../lib/share-review.ts');
const outcome = await import('../lib/share-review-outcome.ts');
const accountChoice = await import('../lib/share-account-choice.ts');
const preparation = await import('../lib/share-preparation.ts');
const inference = await import('../lib/share-carousel-inference.ts');

const rows = (node) =>
  Array.isArray(node)
    ? node.flatMap(rows)
    : node && typeof node === 'object'
      ? [node, ...rows(node.props?.children)]
      : [];
const find = (tree, type) => rows(tree).find((node) => node.type === type);
const button = (tree, label) => {
  const match = rows(tree).find(
    (node) =>
      (['Button', 'button'].includes(node.type) ||
        node.type?.name === 'TipButton') &&
      (node.props['aria-label'] === label || textOf(node).trim() === label),
  );
  assert.ok(match, 'Missing button: ' + label);
  return match;
};
const alerts = (tree) =>
  rows(tree)
    .filter((node) => node.props?.role === 'alert')
    .map(textOf)
    .join(' ');
const inertUI = (names) =>
  Object.fromEntries(names.map((name) => [name, name]));

function fixture(t) {
  const storage = new Map();
  const globals = {
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    window: {
      matchMedia: () => ({ matches: true }),
      addEventListener() {},
      removeEventListener() {},
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() =>
      descriptor
        ? Object.defineProperty(globalThis, name, descriptor)
        : delete globalThis[name],
    );
  }
  t.mock.method(globalThis, 'fetch', () => {
    throw Error('Unexpected network request in offline schedule test');
  });
  t.mock.method(Date, 'now', () => Date.parse('2026-10-04T12:00:00Z'));
  t.mock.method(globalThis, 'setInterval', () => 0);
  const h = hookHost(),
    dialogHost = hookHost(),
    cache = new ReadCache();
  const accounts = ['a', 'b'].map((id) => ({
    id: 'account-' + id,
    name: 'Account ' + id,
    platform: 'whatsapp',
    provider: 'zernio',
    status: 'active',
  }));
  const blank = blankCampaign();
  const poster = {
    ...canvasesFor(blank)[0],
    id: 'poster-a',
    name: 'Complete poster',
    format: 'portrait',
    document: imageDocument(
      '/api/assets/00000001-1111-4111-a111-111111111111',
      'portrait',
    ),
  };
  let campaign = review.setShareAccount(
    {
      ...blank,
      id: '11111111-1111-4111-a111-111111111111',
      campaignId: 'organization-a',
      revision: 2,
      name: 'Schedule recovery fixture',
      document: poster.document,
      canvases: [poster],
      activeCanvasId: poster.id,
      format: poster.format,
    },
    accounts[0],
    true,
    'destination-a',
  );
  campaign = {
    ...campaign,
    destinations: campaign.destinations.map((destination) => ({
      ...destination,
      canvasIds: [poster.id],
      caption: 'Join us at the long table.',
      captionBasis: content.eventFingerprint(campaign),
      options: {
        ...destination.options,
        conversationId: 'owned-conversation-a',
        recipientName: 'Fixture group',
      },
    })),
  };
  const f = {
    h,
    dialogHost,
    cache,
    storage,
    campaign,
    requests: [],
    saves: 0,
    media: [
      {
        id: '22222222-2222-4222-a222-222222222222',
        name: 'Prepared poster',
        kind: 'image',
        contentType: 'image/jpeg',
        bytes: 12345,
        width: 1080,
        height: 1350,
        canvasId: poster.id,
        sourceFingerprint: 'exact-reviewed-poster',
        presentation: 'feed',
      },
    ],
    apply(update) {
      const next = update(f.campaign);
      if (next !== f.campaign) {
        f.campaign = next;
        h.invalidate();
      }
    },
  };
  const receiptRead = { data: { deliveries: [] }, load: async () => {} };
  const { ShareFlow } = loadModule(
    'components/studio/social-share.tsx',
    {
      ...ui,
      react: {
        ...h.hooks,
        useLayoutEffect: (...args) => h.hooks.useEffect(...args),
      },
      'react-dom': { createPortal: (node) => node },
      'lucide-react': inertUI([
        'ArrowLeft',
        'ArrowUp',
        'CalendarDays',
        'Check',
        'ChevronLeft',
        'ChevronRight',
        'Clock3',
        'Copy',
        'Download',
        'ImagePlus',
        'Info',
        'Layers',
        'LoaderCircle',
        'PenLine',
        'Plus',
        'X',
      ]),
      '@/components/loading-indicator': {
        LoadingIndicator: 'LoadingIndicator',
      },
      '@/components/ui/tabs': inertUI([
        'Tabs',
        'TabsList',
        'TabsTrigger',
        'TabsContent',
      ]),
      '@/components/ui/textarea': { Textarea: 'Textarea' },
      '@/components/ui/tooltip': inertUI([
        'Tooltip',
        'TooltipContent',
        'TooltipTrigger',
      ]),
      '@/hooks/use-studio-location': {
        useStudioLocation: () => ({ params: new URLSearchParams('step=2') }),
        openStudioHash() {
          throw Error('Unexpected navigation');
        },
      },
      '@/lib/studio-navigation': {
        studioNavigationHref() {
          throw Error('Unexpected navigation');
        },
      },
      '@/hooks/use-cached-read': { useCachedRead: () => receiptRead },
      './event-outreach': {
        useCopyLink: () => ({ copied: false, copy() {}, label: 'Copy link' }),
      },
      '@/hooks/use-share-review-media': {
        useShareReviewMedia: () => ({
          preparing: false,
          error: '',
          forDestination: () => f.media,
        }),
      },
      '@/lib/client': {
        api(url, options) {
          assert.equal(url, '/api/publish');
          assert.equal(options.method, 'POST');
          const request = { ...deferred(), ...options, url };
          f.requests.push(request);
          return request.promise;
        },
      },
      '@/lib/notifications': {
        toast: {
          error() {
            throw Error('Unexpected toast');
          },
        },
      },
      '@/lib/social-client': {},
      '@/lib/export': {},
      '@/lib/canvases': { canvasesFor, eventPosterCanvas },
      '@/lib/document': documentModel,
      '@/lib/event-content': content,
      '@/lib/social-contract': contract,
      '@/lib/social-post-links': postLinks,
      '@/lib/social-connect-return': connectReturn,
      '@/lib/share-review': review,
      '@/lib/share-review-outcome': outcome,
      '@/lib/share-account-choice': accountChoice,
      '@/lib/share-preparation': preparation,
      '@/lib/share-carousel-inference': inference,
      './read-cache': { useReadCache: () => cache },
      './social-feedback.module.css': { default: {} },
      ...Object.fromEntries(
        [
          ['social-accounts', 'ConnectionDialog'],
          ['social-activity', 'SocialActivity'],
          ['poster', 'Poster'],
          ['social-preview', 'SharePreview'],
          ['share-account-avatar', 'ShareAccountAvatar'],
          ['social-platform-icon', 'SocialPlatformIcon'],
          ['share-audio-picker', 'ShareAudioPicker'],
          ['share-post-options', 'SharePostOptions'],
          ['share-poster-dialog', 'SharePosterDialog'],
          ['share-schedule-dialog', 'ShareScheduleDialog'],
          ['share-receipts', 'ShareReceipts'],
          ['carousel-groups-dialog', 'CarouselGroupsDialog'],
        ].map(([path, name]) => ['./' + path, { [name]: name }]),
      ),
    },
    ['ShareFlow'],
  );
  const { ShareScheduleDialog } = loadModule(
    'components/studio/share-schedule-dialog.tsx',
    {
      ...ui,
      react: {
        ...dialogHost.hooks,
        useLayoutEffect: (...args) => dialogHost.hooks.useEffect(...args),
      },
      './date-field': { DateField: 'DateField' },
      '@/lib/share-review': review,
      '@/lib/social-contract': contract,
      '@/lib/social-post-links': postLinks,
      '@/lib/social-connect-return': connectReturn,
      '@/lib/social-state': { browserTimeZone: () => 'UTC' },
    },
  );
  const props = () => ({
    campaign: f.campaign,
    onChange: (update) => f.apply(update),
    accounts,
    services: {
      publishing: true,
      socialSandbox: true,
      ai: false,
      copywriting: false,
    },
    onSave: async () => {
      f.saves++;
      return f.campaign;
    },
    onActivityCreated() {},
    generatingDesign: false,
    accountChoice: {
      status: 'resolved',
      eventId: f.campaign.id,
      organizationId: f.campaign.campaignId,
      accountIds: accounts.map((a) => a.id),
      source: 'event',
      refreshing: false,
      error: '',
    },
  });
  f.render = () => {
    h.render(() => ShareFlow(props()));
    dialogHost.render(() =>
      ShareScheduleDialog(find(h.output, 'ShareScheduleDialog').props),
    );
  };
  f.flush = async () => {
    await h.flush();
    f.render();
    await dialogHost.flush();
    f.render();
  };
  f.open = () => {
    const trigger = button(h.output, 'Schedule this post');
    assert.equal(trigger.props.disabled, false);
    trigger.props.onClick();
    f.render();
    assert.equal(dialogHost.output.props.open, true);
  };
  f.confirm = () => {
    const confirm = button(dialogHost.output, 'Schedule post');
    assert.equal(confirm.props.disabled, false);
    confirm.props.onClick();
    f.render();
  };
  f.reject = async (
    status = 409,
    message = 'Explicit review rejected; no platform write.',
  ) => {
    f.requests.at(-1).reject(Object.assign(Error(message), { status }));
    await f.flush();
  };
  f.fields = () => ({
    date: find(dialogHost.output, 'DateField').props.value,
    zone: find(dialogHost.output, 'ChoiceSelect').props.value,
  });
  f.render();
  t.after(() => {
    dialogHost.unmount();
    h.unmount();
    cache.clear();
  });
  return f;
}

test('held schedule submission reports explicit rejection inside the actual dialog, retains exact review and makes no automatic retry', async (t) => {
  const f = fixture(t);
  f.open();
  const fields = f.fields(),
    before = structuredClone(f.campaign);
  const confirm = button(f.dialogHost.output, 'Schedule post').props.onClick;
  confirm();
  confirm();
  await f.flush();
  assert.equal(f.requests.length, 1);
  assert.equal(button(f.dialogHost.output, 'Scheduling…').props.disabled, true);
  assert.equal(find(f.dialogHost.output, 'DateField').props.disabled, true);
  assert.equal(button(f.dialogHost.output, 'Cancel').props.disabled, true);
  const sent = JSON.parse(f.requests[0].body);
  assert.equal(sent.targets[0].options.conversationId, 'owned-conversation-a');
  assert.equal(sent.targets[0].caption, before.destinations[0].caption);
  assert.deepEqual(sent.targets[0].media, f.media);
  assert.equal(
    sent.schedules[0].at,
    review.scheduleFromWallTime(fields.date, fields.zone),
  );
  await f.reject();
  assert.match(alerts(f.dialogHost.output), /Explicit review rejected/);
  assert.equal(f.dialogHost.output.props.open, true);
  assert.equal(
    button(f.dialogHost.output, 'Schedule post').props.disabled,
    false,
  );
  assert.equal(find(f.dialogHost.output, 'DateField').props.disabled, false);
  assert.deepEqual(f.fields(), fields);
  assert.deepEqual(f.campaign, before);
  assert.equal(
    f.storage.size,
    0,
    'explicit rejection releases only the rejected request',
  );
  await f.flush();
  assert.equal(f.requests.length, 1);
  f.confirm();
  await f.flush();
  assert.equal(alerts(f.dialogHost.output), '');
  assert.equal(
    f.requests.length,
    2,
    'a second attempt requires an explicit native confirmation',
  );
  assert.notEqual(JSON.parse(f.requests[1].body).requestId, sent.requestId);
  await f.reject(422, 'Second explicit rejection');
  assert.match(alerts(f.dialogHost.output), /Second explicit rejection/);
});

test('changing timing or closing and reopening clears submission feedback while keeping schedule fields', async (t) => {
  const f = fixture(t);
  f.open();
  f.confirm();
  await f.flush();
  await f.reject();
  assert.match(alerts(f.dialogHost.output), /Explicit review rejected/);
  find(f.dialogHost.output, 'DateField').props.onValueChange(
    '2026-10-05T15:30',
  );
  f.render();
  assert.equal(alerts(f.dialogHost.output), '');
  f.confirm();
  await f.flush();
  await f.reject();
  assert.match(alerts(f.dialogHost.output), /Explicit review rejected/);
  find(f.dialogHost.output, 'ChoiceSelect').props.onValueChange(
    'America/Edmonton',
  );
  f.render();
  assert.equal(alerts(f.dialogHost.output), '');
  f.confirm();
  await f.flush();
  await f.reject();
  assert.match(alerts(f.dialogHost.output), /Explicit review rejected/);
  const fields = f.fields();
  button(f.dialogHost.output, 'Cancel').props.onClick();
  f.render();
  assert.equal(f.dialogHost.output.props.open, false);
  f.open();
  assert.equal(alerts(f.dialogHost.output), '');
  assert.deepEqual(f.fields(), fields);
  assert.equal(f.requests.length, 3);
});

test('changed account, post, caption, recipient or prepared media cannot inherit an earlier review error, even on return', async (t) => {
  const f = fixture(t);
  f.open();
  const transforms = [
    (d) => ({ ...d, accountId: 'account-b' }),
    (d) => ({ ...d, id: 'destination-b' }),
    (d) => ({ ...d, caption: 'Another reviewed caption' }),
    (d) => ({
      ...d,
      options: { ...d.options, conversationId: 'owned-conversation-b' },
    }),
  ];
  for (const transform of transforms) {
    f.confirm();
    await f.flush();
    await f.reject();
    assert.match(alerts(f.dialogHost.output), /Explicit review rejected/);
    const before = f.campaign;
    f.apply((c) => ({ ...c, destinations: c.destinations.map(transform) }));
    f.render();
    assert.equal(alerts(f.dialogHost.output), '');
    f.apply(() => before);
    f.render();
    assert.equal(alerts(f.dialogHost.output), '');
  }
  f.confirm();
  await f.flush();
  await f.reject();
  assert.match(alerts(f.dialogHost.output), /Explicit review rejected/);
  f.media = f.media.map((media) => ({
    ...media,
    sourceFingerprint: 'replacement-prepared-image',
  }));
  f.render();
  assert.equal(alerts(f.dialogHost.output), '');
});

test('a late rejection from an obsolete open review cannot enter the current schedule dialog', async (t) => {
  const f = fixture(t);
  f.open();
  f.confirm();
  await f.flush();
  f.apply((c) => ({
    ...c,
    destinations: c.destinations.map((d) => ({
      ...d,
      caption: 'Newer review',
    })),
  }));
  f.render();
  await f.reject();
  assert.equal(alerts(f.dialogHost.output), '');
  assert.equal(f.requests.length, 1);
});

for (const outcome of ['network', 'server', 'receipt']) {
  test(`ambiguous ${outcome} outcome stays readable in the dialog and uses only the existing exact saved-request check`, async (t) => {
    const f = fixture(t);
    f.open();
    const fields = f.fields();
    f.confirm();
    await f.flush();
    const original = f.requests[0].body;
    if (outcome === 'receipt')
      f.requests[0].resolve({ requestId: 'unconfirmed', deliveries: [] });
    else
      f.requests[0].reject(
        Object.assign(
          Error('Outcome unknown'),
          outcome === 'server' ? { status: 503 } : {},
        ),
      );
    await f.flush();
    assert.match(
      alerts(f.dialogHost.output),
      /Outcome unknown|receipt is not confirmed/,
    );
    assert.match(textOf(f.dialogHost.output), /Cancel to check its receipt/);
    assert.deepEqual(f.fields(), fields);
    assert.equal(
      button(f.dialogHost.output, 'Schedule post').props.disabled,
      true,
    );
    assert.equal(find(f.dialogHost.output, 'DateField').props.disabled, true);
    assert.equal(
      find(f.dialogHost.output, 'ChoiceSelect').props.disabled,
      true,
    );
    button(f.dialogHost.output, 'Schedule post').props.onClick();
    await f.flush();
    assert.equal(f.requests.length, 1);
    assert.equal(f.storage.get(`irsal-send:${f.campaign.id}`), original);
    button(f.dialogHost.output, 'Cancel').props.onClick();
    f.render();
    assert.equal(f.dialogHost.output.props.open, false);
    button(f.h.output, 'Check saved request').props.onClick();
    await f.flush();
    assert.equal(f.requests.length, 2);
    assert.equal(
      f.requests[1].body,
      original,
      'recovery replays full canonical bytes, identity and timing',
    );
    await f.reject(409, 'Saved request remains unresolved');
    assert.equal(f.storage.get(`irsal-send:${f.campaign.id}`), original);
    assert.equal(f.requests.length, 2);
    assert.equal(alerts(f.dialogHost.output), '');
  });
}

test('closing a review or unmounting invalidates late component submission feedback', async () => {
  const h = hookHost();
  const result = deferred();
  const { ShareScheduleDialog } = loadModule(
    'components/studio/share-schedule-dialog.tsx',
    {
      ...ui,
      react: {
        ...h.hooks,
        useLayoutEffect: (...args) => h.hooks.useEffect(...args),
      },
      './date-field': { DateField: 'DateField' },
      '@/lib/share-review': review,
      '@/lib/social-contract': contract,
      '@/lib/social-post-links': postLinks,
      '@/lib/social-connect-return': connectReturn,
      '@/lib/social-state': { browserTimeZone: () => 'UTC' },
    },
  );
  let props = {
    open: true,
    reviewKey: 'original-review',
    busy: false,
    pending: false,
    onOpenChange() {},
    onConfirm: () => result.promise,
  };
  h.render(() => ShareScheduleDialog(props));
  button(h.output, 'Schedule post').props.onClick();
  props = { ...props, open: false };
  h.render();
  props = { ...props, open: true };
  h.render();
  result.resolve('Old closed-review rejection');
  await h.flush();
  assert.equal(alerts(h.output), '');
  const late = deferred();
  props = { ...props, onConfirm: () => late.promise };
  h.render();
  button(h.output, 'Schedule post').props.onClick();
  h.render();
  const before = h.output;
  h.unmount();
  late.resolve('Unmounted rejection');
  await h.flush();
  assert.equal(h.output, before);
});
