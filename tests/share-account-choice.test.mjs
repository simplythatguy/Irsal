import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
registerHooks({
  resolve(s, c, next) {
    return next(
      s.startsWith('.') &&
        !c.parentURL?.includes('/node_modules/') &&
        !extname(s)
        ? s + '.ts'
        : s,
      c,
    );
  },
});
const { blankCampaign } = await import('../lib/document.ts');
const { ReadCache } = await import('../lib/read-cache.ts');
const { initializeCachedRead } = await import('../lib/cached-read-state.ts');
const {
  resolveShareAccountChoice,
  resolvedShareAccounts,
  shareConnectionChoices,
  organizationAccountDefaultsUrl,
  requireShareAccountChoice,
} = await import('../lib/share-account-choice.ts');
const event = { ...blankCampaign(), id: 'event', campaignId: 'org' };
const accounts = ['a', 'b'].map((id) => ({
  id,
  name: id,
  platform: 'instagram',
  provider: 'zernio',
  status: 'active',
}));
const url = organizationAccountDefaultsUrl('org');
const read = (data = null, extra = {}) => ({
  url,
  data,
  busy: !data,
  error: '',
  ...extra,
});
const saved = (connectedAccountIds, revision = 1) => ({
  organizationId: 'org',
  revision,
  connectedAccountIds,
});
const selected = (c, r) =>
  resolvedShareAccounts(c, accounts, resolveShareAccountChoice(c, r)).map(
    (a) => a.id,
  );

test('Share discovers exactly the eight requested platforms before an account is connected', () => {
  const choice = resolveShareAccountChoice(event, read(saved([], 0)));
  const entries = shareConnectionChoices(event, [], choice);
  assert.deepEqual(
    entries.map((entry) => entry.platform),
    [
      'instagram',
      'whatsapp',
      'x',
      'youtube',
      'linkedin',
      'discord',
      'slack',
      'tiktok',
    ],
  );
  assert.ok(entries.every((entry) => !entry.hasConnectedAccount));
});

test('discovery supplements separate connected accounts without changing their spatial order', () => {
  const owned = [
    { ...accounts[0], id: 'x', platform: 'x' },
    ...accounts,
    { ...accounts[0], id: 'legacy', platform: 'facebook' },
  ];
  const choice = resolveShareAccountChoice(event, read(saved([], 0)));
  assert.deepEqual(
    resolvedShareAccounts(event, owned, choice).map((a) => a.id),
    ['x', 'a', 'b'],
  );
  assert.deepEqual(
    shareConnectionChoices(event, owned, choice).map((entry) => entry.platform),
    ['whatsapp', 'youtube', 'linkedin', 'discord', 'slack', 'tiktok'],
  );
  assert.deepEqual(
    owned.map((a) => a.id),
    ['x', 'a', 'b', 'legacy'],
  );
});

test('an excluded connected platform opens account choices and never becomes selectable by discovery', () => {
  const none = resolveShareAccountChoice(event, read(saved([])));
  const entries = shareConnectionChoices(event, accounts, none);
  assert.equal(entries.length, 8);
  assert.deepEqual(entries[0], {
    platform: 'instagram',
    hasConnectedAccount: true,
  });
  assert.ok(entries.slice(1).every((entry) => !entry.hasConnectedAccount));
  assert.deepEqual(resolvedShareAccounts(event, accounts, none), []);
  const override = {
    ...event,
    organizationOverrides: { connectedAccountIds: ['b'] },
  };
  const choice = resolveShareAccountChoice(override, read(saved([])));
  assert.deepEqual(
    resolvedShareAccounts(override, accounts, choice).map((a) => a.id),
    ['b'],
  );
  assert.ok(
    shareConnectionChoices(override, accounts, choice).every(
      (entry) => entry.platform !== 'instagram',
    ),
  );
});

test('discovery does not present stale or unresolved account choices as a disconnected workspace', () => {
  const resolved = resolveShareAccountChoice(event, read(saved([], 0)));
  for (const choice of [
    resolveShareAccountChoice(event, read()),
    resolveShareAccountChoice(event, read(null, { error: 'Offline' })),
    { ...resolved, eventId: 'another-event' },
    { ...resolved, organizationId: 'another-org' },
  ]) {
    assert.deepEqual(shareConnectionChoices(event, accounts, choice), []);
  }
});

test('slow and failed uncached account defaults never expose owned accounts', () => {
  for (const state of [read(), read(null, { busy: false, error: 'Offline' })]) {
    const choice = resolveShareAccountChoice(event, state);
    assert.notEqual(choice.status, 'resolved');
    assert.deepEqual(resolvedShareAccounts(event, accounts, choice), []);
    assert.throws(
      () => requireShareAccountChoice(event, choice),
      /loading|Retry/,
    );
  }
});
test('only a successful revision-zero read allows all; saved none and subsets remain exact', () => {
  assert.deepEqual(selected(event, read(saved([], 0))), ['a', 'b']);
  assert.deepEqual(selected(event, read(saved([]))), []);
  assert.deepEqual(selected(event, read(saved(['b']))), ['b']);
  assert.deepEqual(selected(event, read(saved(['missing']))), []);
});
test('event overrides including empty choices beat organization defaults and uncached reads', () => {
  for (const state of [
    read(),
    read(saved(['a'])),
    read(null, { error: 'Offline' }),
  ]) {
    assert.deepEqual(
      selected(
        { ...event, organizationOverrides: { connectedAccountIds: [] } },
        state,
      ),
      [],
    );
    assert.deepEqual(
      selected(
        { ...event, organizationOverrides: { connectedAccountIds: ['b'] } },
        state,
      ),
      ['b'],
    );
  }
});
test('refresh retains known exact choices, including revision zero and failed refreshes', () => {
  for (const [data, expected] of [
    [saved(['b']), ['b']],
    [saved([]), []],
    [saved([], 0), ['a', 'b']],
  ]) {
    for (const extra of [
      { busy: true },
      { busy: false, error: 'Retry later' },
    ]) {
      const choice = resolveShareAccountChoice(event, read(data, extra));
      assert.equal(choice.status, 'resolved');
      assert.deepEqual(
        resolvedShareAccounts(event, accounts, choice).map((a) => a.id),
        expected,
      );
    }
  }
});
test('old event, organization, and mismatched response scopes never carry choices into another scope', () => {
  const old = resolveShareAccountChoice(event, read(saved(['b'])));
  assert.deepEqual(
    resolvedShareAccounts({ ...event, id: 'new-event' }, accounts, old),
    [],
  );
  assert.deepEqual(
    selected({ ...event, campaignId: 'new-org' }, read(saved(['b']))),
    [],
  );
  assert.deepEqual(
    selected(event, read({ ...saved(['b']), organizationId: 'new-org' })),
    [],
  );
  assert.deepEqual(
    selected(
      event,
      read(saved(['b']), { url: organizationAccountDefaultsUrl('new-org') }),
    ),
    [],
  );
});
test('an exact cached scope initializes immediately while an uncached organization waits', () => {
  const cache = new ReadCache();
  cache.remember(url, saved(['b']));
  const known = initializeCachedRead(cache, url, true);
  assert.deepEqual(selected(event, known), ['b']);
  const next = { ...event, campaignId: 'new-org' };
  const unknown = initializeCachedRead(
    cache,
    organizationAccountDefaultsUrl(next.campaignId),
    true,
    known,
  );
  assert.equal(resolveShareAccountChoice(next, unknown).status, 'loading');
  assert.deepEqual(selected(next, unknown), []);
});
