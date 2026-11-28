import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import {
  button,
  hookHost,
  loadModule,
  nodes,
  readTransport,
  textOf,
  ui,
} from './fixtures/read-state-harness.mjs';
import { ReadCache } from '../lib/read-cache.ts';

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
const analytics = await import('../lib/analytics-cache.ts');
const monitoring = await import('../lib/event-monitoring.ts');
const contract = await import('../lib/social-contract.ts');
const noWrite = () => {
  throw Error('Unexpected write or navigation');
};
const control = (tree, label) =>
  nodes(tree).find((node) => node.props?.['aria-label'] === label);
function globals(t) {
  for (const [key, value] of Object.entries({
    window: { addEventListener() {}, removeEventListener() {} },
    document: { visibilityState: 'visible' },
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() =>
      descriptor
        ? Object.defineProperty(globalThis, key, descriptor)
        : delete globalThis[key],
    );
  }
  t.mock.method(globalThis, 'setInterval', () => 1);
  t.mock.method(globalThis, 'clearInterval', () => {});
  t.mock.method(globalThis, 'fetch', noWrite);
}
function fixture(path, name, props, extra = {}) {
  const host = hookHost(),
    cache = new ReadCache(),
    transport = readTransport();
  const dependencies = {
    ...ui,
    react: { ...host.hooks, lazy: () => 'Lazy', Suspense: 'Suspense' },
    '@/lib/client': { api: transport.api },
    './read-cache': { useReadCache: () => cache },
    '@/components/studio/read-cache': { useReadCache: () => cache },
    '@/hooks/use-studio-location': {
      useStudioLocation: () => ({ query: {} }),
      openStudioView: noWrite,
    },
    './read-placeholder': { ReadPlaceholder: 'ReadPlaceholder' },
    './search-field': { SearchField: 'SearchField' },
    './social-feedback.module.css': { default: {} },
    ...extra,
  };
  dependencies['@/hooks/use-studio-state'] = loadModule(
    'hooks/use-studio-state.ts',
    dependencies,
  );
  const Component = loadModule(
    path,
    dependencies,
    name === 'ManagePosts' ? [name] : [],
  )[name];
  const f = {
    host,
    cache,
    ...transport,
    props,
    render: () => host.render(() => Component(f.props)),
  };
  f.render();
  return f;
}
const account = {
  id: 'account-a',
  platform: 'instagram',
  provider: 'zernio',
  name: 'Library',
};
const post = (id, caption, eventId = 'event-a') => ({
  id,
  caption,
  designId: eventId,
  designName: 'Workshop',
  account,
  format: 'post',
  status: 'published',
  records: [],
  createdAt: '2026-10-01',
  publishedAt: '2026-10-01',
  scheduledAt: null,
  hiddenAt: null,
});
const page = (posts = []) => ({
  posts,
  accounts: [account],
  nextCursor: null,
  refreshing: false,
  sandbox: true,
});

test('Posts requests exact server filters and discards the prior event/search response', async (t) => {
  t.after(() => f.host.unmount());
  globals(t);
  const f = fixture(
    'components/studio/event-monitoring.tsx',
    'ManagePosts',
    { eventId: 'event-a' },
    {
      '@/lib/analytics-cache': analytics,
      '@/lib/event-monitoring': monitoring,
      '@/lib/event-page-state': await import('../lib/event-page-state.ts'),
      '@/lib/social-contract': contract,
      '@/lib/social-state': await import('../lib/social-state.ts'),
      '@/lib/studio-overview': await import('../lib/studio-overview.ts'),
      '@/lib/studio-route': await import('../lib/studio-route.ts'),
      '@/lib/social-post-links': await import('../lib/social-post-links.ts'),
      '@/components/ui/tabs': Object.fromEntries(
        ['Tabs', 'TabsList', 'TabsTrigger', 'TabsContent'].map((name) => [
          name,
          name,
        ]),
      ),
      './social-activity': {
        DeliveryBadge: 'DeliveryBadge',
        DeliveryDetail: 'DeliveryDetail',
        PostThumb: 'PostThumb',
      },
      './climbing-count': { ClimbingCount: 'ClimbingCount' },
      './social-accounts': { PlatformMark: 'PlatformMark' },
      './screen-modules': {
        loadInbox: { Screen: 'MonitoringInbox' },
        loadAudience: { Screen: 'MonitoringContacts' },
      },
    },
  );
  const reads = () =>
    f.requests.filter((r) => r.url.startsWith('/api/social/analytics'));
  const receipts = (event) =>
    f.requests.filter(
      (r) =>
        r.url.startsWith('/api/publish?') &&
        new URL(r.url, 'https://local.test').searchParams.get('design') ===
          event,
    );
  await f.host.flush();
  assert.equal(
    new URL(receipts('event-a')[0].url, 'https://local.test').searchParams.get(
      'filter',
    ),
    'scheduled',
  );
  assert.equal(
    new URL(reads()[0].url, 'https://local.test').searchParams.get('event'),
    'event-a',
  );
  // Filters appear once the event has more than one post to sort.
  receipts('event-a')[0].resolve({
    deliveries: ['one', 'two'].map((id) => ({
      ...post('queued-' + id, 'Queued ' + id, 'event-a'),
      status: 'scheduled',
      scheduledAt: '2027-01-01',
      publishedAt: null,
      updatedAt: '2026-10-02',
    })),
    updates: [],
    nextCursor: null,
  });
  await f.host.flush();
  control(f.host.output, 'Search event posts').props.onChange({
    target: { value: 'needle' },
  });
  await f.host.flush();
  assert.equal(
    new URL(reads()[1].url, 'https://local.test').searchParams.get('search'),
    'needle',
  );
  reads()[0].resolve(page([post('stale', 'Stale unrelated receipt')]));
  await f.host.flush();
  assert.doesNotMatch(textOf(f.host.output), /Stale unrelated/);
  reads()[1].resolve(page([post('match', 'Needle result')]));
  await f.host.flush();
  assert.match(textOf(f.host.output), /Needle result/);
  assert.match(textOf(f.host.output), /Sandbox/);
  control(f.host.output, 'Post account').props.onValueChange('account-a');
  await f.host.flush();
  const query = new URL(reads()[2].url, 'https://local.test').searchParams;
  assert.equal(query.get('event'), 'event-a');
  assert.equal(query.get('account'), 'account-a');
  assert.equal(query.get('search'), 'needle');
  assert.notEqual(reads()[2].url, reads()[1].url);
  f.props.eventId = 'event-b';
  f.render();
  await f.host.flush();
  reads()[2].resolve(page([post('late', 'Wrong event late receipt')]));
  await f.host.flush();
  assert.doesNotMatch(textOf(f.host.output), /Wrong event late|Needle result/);
  assert.equal(
    new URL(reads()[3].url, 'https://local.test').searchParams.get('event'),
    'event-b',
  );
  reads()[3].resolve(page());
  await f.host.flush();
  assert.match(textOf(f.host.output), /No Irsal posts for this event/);
  receipts('event-b')[0].resolve({
    deliveries: [
      {
        ...post('soon', 'Upcoming launch', 'event-b'),
        status: 'scheduled',
        scheduledAt: '2027-01-01',
        publishedAt: null,
        updatedAt: '2026-10-02',
      },
    ],
    updates: [],
    nextCursor: null,
  });
  await f.host.flush();
  assert.match(textOf(f.host.output), /Upcoming launch/);
  assert.doesNotMatch(textOf(f.host.output), /No Irsal posts for this event/);
});

function inboxFixture() {
  return fixture(
    'components/studio/social-inbox.tsx',
    'StudioInbox',
    {
      monitoring: { query: { account: 'account-a' }, onNavigate: noWrite },
    },
    {
      '@/lib/social-client': { uploadSocialMedia: noWrite },
      '@/lib/social-operation-client': { socialWrite: noWrite },
      './social-template-dialog': {
        SocialTemplateDialog: 'SocialTemplateDialog',
      },
      './composer-expand': {
        useComposerExpand: () => ({ expanded: false, button: null }),
      },
    },
  );
}
const conversation = (id, name, preview = '') => ({
  id,
  name,
  preview,
  accountId: 'account-a',
  platform: 'instagram',
  status: 'active',
  sandbox: false,
  updatedAt: null,
  unread: null,
});

test('Inbox visibly limits search to loaded names/previews and searches an available earlier page without inventing provider search', async (t) => {
  t.after(() => f.host.unmount());
  globals(t);
  const f = inboxFixture();
  await f.host.flush();
  f.requests[0].resolve({
    accounts: [account],
    conversations: [conversation('one', 'Alice')],
    nextCursor: 'earlier',
    warnings: [],
  });
  await f.host.flush();
  assert.match(
    textOf(f.host.output),
    /Searches loaded conversation names and previews/,
  );
  const input = control(f.host.output, 'Search loaded conversations');
  assert.equal(input.props.placeholder, 'Search messages');
  assert.equal(input.props['aria-describedby'], 'inbox-search-scope');
  input.props.onChange({ target: { value: 'bea' } });
  await f.host.flush();
  assert.match(
    textOf(f.host.output),
    /No matching loaded conversations. Earlier conversations may still match/,
  );
  button(f.host.output, 'Search earlier conversations').props.onClick();
  await f.host.flush();
  const query = new URL(f.requests[1].url, 'https://local.test').searchParams;
  assert.equal(query.get('cursor'), 'earlier');
  assert.equal(query.get('account'), 'account-a');
  assert.equal(query.has('search'), false);
  f.requests[1].resolve({
    accounts: [account],
    conversations: [conversation('two', 'Bea')],
    nextCursor: null,
    warnings: [],
  });
  await f.host.flush();
  assert.match(textOf(f.host.output), /Bea/);
  assert.doesNotMatch(textOf(f.host.output), /No matching loaded/);
  assert.equal(
    nodes(f.host.output).some(
      (node) => textOf(node).trim() === 'Search earlier conversations',
    ),
    false,
  );
});

test('Inbox does not offer an earlier-history request without a provider cursor', async (t) => {
  t.after(() => f.host.unmount());
  globals(t);
  const f = inboxFixture();
  await f.host.flush();
  f.requests[0].resolve({
    accounts: [account],
    conversations: [conversation('one', 'Alice')],
    nextCursor: null,
    warnings: [],
  });
  await f.host.flush();
  control(f.host.output, 'Search loaded conversations').props.onChange({
    target: { value: 'missing' },
  });
  await f.host.flush();
  assert.match(textOf(f.host.output), /No matching loaded conversations/);
  assert.doesNotMatch(
    textOf(f.host.output),
    /Earlier conversations may still match/,
  );
  assert.equal(
    nodes(f.host.output).some(
      (node) =>
        node.type === 'Button' && /earlier conversations/.test(textOf(node)),
    ),
    false,
  );
  assert.equal(f.requests.length, 1);
});
