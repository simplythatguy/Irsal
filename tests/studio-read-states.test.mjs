import test from 'node:test';
import assert from 'node:assert/strict';
import { ReadCache } from '../lib/read-cache.ts';
import { initializeCachedRead } from '../lib/cached-read-state.ts';
import { shareAudioRows } from '../lib/share-audio.ts';
import {
  button,
  hookHost,
  loadModule,
  nodes,
  readTransport,
  textOf,
  ui,
} from './fixtures/read-state-harness.mjs';

const { LoadingIndicator } = loadModule('components/loading-indicator.tsx', {});
const { ReadPlaceholder } = loadModule(
  'components/studio/read-placeholder.tsx',
  {
    '@/components/loading-indicator': { LoadingIndicator },
  },
);
const spinner = (tree) =>
  nodes(tree).some((node) => 'data-loading-spinner' in (node.props ?? {}));
const control = (tree, name) =>
  nodes(tree).find((node) => node.props?.['aria-label'] === name);
const noWrite = () => {
  throw Error('Unexpected native write');
};

function fixture(path, component, props, extra = {}, cache = new ReadCache()) {
  const host = hookHost(),
    transport = readTransport();
  const dependencies = {
    ...ui,
    react: host.hooks,
    './read-cache': { useReadCache: () => cache },
    '@/components/studio/read-cache': { useReadCache: () => cache },
    '@/lib/client': { api: transport.api },
    '@/lib/cached-read-state': { initializeCachedRead },
    './read-placeholder': { ReadPlaceholder },
    './date-field': { DateField: 'DateField' },
    './search-field': { SearchField: 'SearchField' },
    ...extra,
  };
  dependencies['@/hooks/use-cached-read'] = loadModule(
    'hooks/use-cached-read.ts',
    dependencies,
  );
  const Component = loadModule(
    path,
    dependencies,
    component === 'AudienceItemDialog' ? [component] : [],
  )[component];
  const f = {
    host,
    cache,
    ...transport,
    props,
    render() {
      return host.render(() => Component(f.props));
    },
  };
  f.render();
  return f;
}

function history(cache = new ReadCache()) {
  return fixture(
    'components/studio/overlays.tsx',
    'Overlays',
    {
      modal: 'history',
      campaign: { id: 'event-a', revision: 2, document: { layers: [] } },
      setModal() {},
      change: noWrite,
      onLoad: noWrite,
      services: {},
      onGenerate: noWrite,
      onResize: noWrite,
    },
    {
      '@/lib/notifications': { toast: { error: noWrite, success: noWrite } },
      './campaign-panels': { EventFields: 'EventFields' },
      '@/lib/document': { blankCampaign: noWrite },
    },
    cache,
  );
}
const versions = (revision) => [
  { revision, created_at: '2026-10-04T00:00:00Z', campaign: {} },
];

test('history has a cold spinner, persistent read failure, native retry and a distinct successful empty result', async () => {
  const f = history();
  assert.ok(spinner(f.host.output));
  await f.host.flush();
  assert.equal(f.requests[0].url, '/api/campaigns/event-a/revisions');
  f.requests[0].reject(Error('History unavailable (503)'));
  await f.host.flush();
  assert.equal(spinner(f.host.output), false);
  assert.match(textOf(f.host.output), /History unavailable/);
  assert.doesNotMatch(textOf(f.host.output), /No saved versions/);
  button(f.host.output, 'Retry history').props.onClick();
  f.render();
  assert.ok(spinner(f.host.output));
  assert.equal(button(f.host.output, 'Refresh history').props.disabled, true);
  assert.doesNotMatch(textOf(f.host.output), /History unavailable/);
  await f.host.flush();
  f.requests[1].resolve([]);
  await f.host.flush();
  assert.equal(spinner(f.host.output), false);
  assert.match(textOf(f.host.output), /No saved versions yet/);
  assert.equal(
    nodes(f.host.output).some((node) => node.props?.role === 'alert'),
    false,
  );
  f.host.unmount();
});

test('history reuses exact event/revision cache including empty data and retains rows through a failed refresh', async () => {
  const cache = new ReadCache();
  cache.remember('revisions:event-a:2', versions(1));
  const f = history(cache);
  assert.equal(spinner(f.host.output), false);
  assert.match(textOf(f.host.output), /Revision\s+1/);
  await f.host.flush();
  assert.equal(f.requests.length, 0);
  button(f.host.output, 'Refresh history').props.onClick();
  f.render();
  assert.equal(spinner(f.host.output), false);
  assert.match(textOf(f.host.output), /Revision\s+1/);
  await f.host.flush();
  f.requests[0].reject(Error('Refresh unavailable'));
  await f.host.flush();
  assert.match(textOf(f.host.output), /Revision\s+1/);
  assert.match(textOf(f.host.output), /Refresh unavailable/);
  button(f.host.output, 'Retry history').props.onClick();
  await f.host.flush();
  f.requests[1].resolve([]);
  await f.host.flush();
  f.props.modal = '';
  f.render();
  f.props.modal = 'history';
  f.render();
  assert.equal(spinner(f.host.output), false);
  assert.match(textOf(f.host.output), /No saved versions yet/);
  await f.host.flush();
  assert.equal(f.requests.length, 2);
  f.host.unmount();
});

test('history never shows another event/revision and discards late success or failure after changing scope', async () => {
  const f = history();
  await f.host.flush();
  f.props.campaign = { ...f.props.campaign, id: 'event-b' };
  f.render();
  await f.host.flush();
  f.requests[1].resolve(versions(8));
  await f.host.flush();
  f.requests[0].reject(Error('Old event failed'));
  await f.host.flush();
  assert.match(textOf(f.host.output), /Revision\s+8/);
  assert.doesNotMatch(textOf(f.host.output), /Old event/);
  f.props.campaign = { ...f.props.campaign, revision: 3 };
  f.render();
  assert.ok(spinner(f.host.output));
  assert.doesNotMatch(textOf(f.host.output), /Revision\s+8/);
  await f.host.flush();
  f.props.campaign = { ...f.props.campaign, id: 'event-c' };
  f.render();
  await f.host.flush();
  f.requests[2].resolve(versions(9));
  await f.host.flush();
  assert.ok(spinner(f.host.output));
  assert.doesNotMatch(textOf(f.host.output), /Revision\s+9/);
  f.host.unmount();
});

const chart = (name, supported = true) => ({
  supported,
  favorites: [],
  tracks: name
    ? [{ id: name, name, artist: 'Fixture', preview: false, duration: null }]
    : [],
});
function audio() {
  const f = fixture(
    'components/studio/share-audio-picker.tsx',
    'ShareAudioPicker',
    {
      account: { id: 'account-a' },
      options: { musicCountry: 'US', commercialContentType: 'none' },
      disabled: false,
      onChange: (patch) => {
        f.props.options = { ...f.props.options, ...patch };
        f.host.invalidate();
      },
    },
    { '@/lib/share-audio': { shareAudioRows } },
  );
  return f;
}

test('audio retains country/search after confirmed support while fresh countries load/fail, without wrong-country rows', async () => {
  const f = audio();
  await f.host.flush();
  f.requests[0].resolve(chart('US-only track'));
  await f.host.flush();
  assert.ok(control(f.host.output, 'Music country chart'));
  control(f.host.output, 'Music country chart').props.onValueChange('CA');
  await f.host.flush();
  assert.ok(control(f.host.output, 'Music country chart'));
  assert.ok(control(f.host.output, 'Search music'));
  assert.doesNotMatch(
    textOf(f.host.output),
    /US-only track|No matching tracks/,
  );
  f.requests[1].reject(Error('CA chart unavailable'));
  await f.host.flush();
  assert.ok(control(f.host.output, 'Music country chart'));
  assert.ok(control(f.host.output, 'Search music'));
  assert.match(textOf(f.host.output), /CA chart unavailable/);
  button(f.host.output, 'Retry library').props.onClick();
  await f.host.flush();
  assert.equal(f.requests[2].url, f.requests[1].url);
  f.requests[2].resolve(chart('CA-only track'));
  await f.host.flush();
  assert.match(textOf(f.host.output), /CA-only track/);
  assert.doesNotMatch(textOf(f.host.output), /US-only track/);
  control(f.host.output, 'Music country chart').props.onValueChange('US');
  await f.host.flush();
  assert.match(textOf(f.host.output), /US-only track/);
  assert.equal(f.requests.length, 3);
  f.host.unmount();
});

test('audio hides initially unsupported controls and never borrows capability or late chart data from another account', async () => {
  const f = audio();
  assert.equal(control(f.host.output, 'Music country chart'), undefined);
  assert.match(textOf(f.host.output), /Let TikTok choose music/);
  await f.host.flush();
  f.requests[0].resolve(chart('', false));
  await f.host.flush();
  assert.equal(control(f.host.output, 'Search music'), undefined);
  f.props.account = { id: 'account-b' };
  f.render();
  await f.host.flush();
  f.requests[1].resolve(chart('B track'));
  await f.host.flush();
  control(f.host.output, 'Music country chart').props.onValueChange('GB');
  await f.host.flush();
  f.props.account = { id: 'account-c' };
  f.render();
  assert.equal(control(f.host.output, 'Search music'), undefined);
  await f.host.flush();
  f.requests[2].resolve(chart('Late B track'));
  f.requests[3].resolve(chart('', false));
  await f.host.flush();
  assert.equal(control(f.host.output, 'Search music'), undefined);
  assert.doesNotMatch(textOf(f.host.output), /B track/);
  f.host.unmount();
});

const contact = (id) => ({
  id,
  name: id,
  status: '',
  preview: '',
  tags: [],
  email: '',
  company: '',
  notes: '',
  subscribed: true,
  blocked: false,
  counts: {},
  scheduledAt: null,
  updatedAt: null,
});
const detail = (id) => ({
  item: contact(id),
  reviewHash: id,
  message: id + ' detail',
  steps: [],
  recipients: [],
  logs: [],
  nextSkip: null,
});
const contactUrl = (id, account = 'account-a', skip = 0) =>
  '/api/social/audience?' +
  new URLSearchParams({ kind: 'contacts', id, account, skip: String(skip) });
function audience(cache = new ReadCache()) {
  return fixture(
    'components/studio/social-audience.tsx',
    'AudienceItemDialog',
    {
      kind: 'contacts',
      item: contact('contact-a'),
      account: { id: 'account-a' },
      onClose() {},
      onChanged: noWrite,
    },
    {
      '@/hooks/use-studio-location': {},
      '@/hooks/use-studio-state': {},
      '@/lib/social-operation-client': { socialWrite: noWrite },
      '@/lib/social-state': {},
      '@/lib/social-audience-contract': { audienceKinds: ['contacts'] },
    },
    cache,
  );
}

test('contact failure stops the cold spinner and native retry clears only the read error before showing details', async () => {
  const f = audience();
  assert.ok(spinner(f.host.output));
  await f.host.flush();
  f.requests[0].reject(Error('Contact unavailable'));
  await f.host.flush();
  assert.equal(spinner(f.host.output), false);
  assert.match(textOf(f.host.output), /Contact unavailable/);
  button(f.host.output, 'Retry details').props.onClick();
  f.render();
  assert.ok(spinner(f.host.output));
  assert.doesNotMatch(textOf(f.host.output), /Contact unavailable/);
  await f.host.flush();
  assert.equal(f.requests[1].url, contactUrl('contact-a'));
  f.requests[1].resolve(detail('contact-a'));
  await f.host.flush();
  assert.equal(spinner(f.host.output), false);
  assert.match(textOf(f.host.output), /contact-a detail/);
  f.host.unmount();
});

test('contact cache is exact to account/contact and known details survive refresh failure without stale completion', async () => {
  const cache = new ReadCache();
  cache.remember(contactUrl('contact-a'), detail('contact-a'));
  const f = audience(cache);
  assert.equal(spinner(f.host.output), false);
  await f.host.flush();
  assert.equal(f.requests.length, 0);
  button(f.host.output, 'Refresh details').props.onClick();
  f.render();
  assert.equal(spinner(f.host.output), false);
  assert.match(textOf(f.host.output), /contact-a detail/);
  await f.host.flush();
  f.requests[0].reject(Error('Detail refresh failed'));
  await f.host.flush();
  assert.match(textOf(f.host.output), /contact-a detail/);
  assert.match(textOf(f.host.output), /Detail refresh failed/);
  button(f.host.output, 'Retry details').props.onClick();
  await f.host.flush();
  f.props.account = { id: 'account-b' };
  f.render();
  assert.ok(spinner(f.host.output));
  assert.doesNotMatch(
    textOf(f.host.output),
    /contact-a detail|Detail refresh failed/,
  );
  await f.host.flush();
  f.requests[1].resolve(detail('stale-contact'));
  f.requests[2].resolve(detail('account-b-contact'));
  await f.host.flush();
  assert.match(textOf(f.host.output), /account-b-contact detail/);
  assert.doesNotMatch(textOf(f.host.output), /stale-contact/);
  f.host.unmount();
});

test('contact page retry repeats the failed offset and retains already loaded recipients', async () => {
  const f = audience();
  await f.host.flush();
  f.requests[0].resolve({
    ...detail('contact-a'),
    nextSkip: 20,
    recipients: [
      { id: 'first', name: 'First recipient', status: 'sent', error: '' },
    ],
  });
  await f.host.flush();
  button(f.host.output, 'Load more results').props.onClick();
  await f.host.flush();
  f.requests[1].reject(Error('Next page unavailable'));
  await f.host.flush();
  assert.match(textOf(f.host.output), /First recipient/);
  button(f.host.output, 'Retry details').props.onClick();
  await f.host.flush();
  assert.equal(f.requests[2].url, contactUrl('contact-a', 'account-a', 20));
  f.requests[2].resolve({
    ...detail('contact-a'),
    recipients: [
      { id: 'second', name: 'Second recipient', status: 'sent', error: '' },
    ],
  });
  await f.host.flush();
  assert.match(textOf(f.host.output), /First recipient/);
  assert.match(textOf(f.host.output), /Second recipient/);
  assert.equal(
    (textOf(f.host.output).match(/First recipient/g) ?? []).length,
    1,
  );
  f.host.unmount();
});
