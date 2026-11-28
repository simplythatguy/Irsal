import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsQuery } from '../lib/analytics-cache.ts';
import {
  eventMonitoringPosts,
  monitoringMetric,
  previousMonitoringPost,
  monitoringComparison,
  eventPostsWithReceipts,
} from '../lib/event-monitoring.ts';

const post = (changes = {}) => ({
  id: 'post',
  designId: 'event-a',
  designName: 'Event A',
  campaignName: 'Organization',
  account: {
    id: 'account-a',
    platform: 'instagram',
    provider: 'zernio',
    name: 'Owned account',
  },
  format: 'post',
  sandbox: false,
  status: 'published',
  hiddenAt: null,
  publishedAt: '2026-10-03T18:00:00Z',
  createdAt: '2026-10-03T17:59:00Z',
  scheduledAt: null,
  caption: 'Supplied event facts',
  records: [],
  ...changes,
});

test('event posts use event/design identity, remove hidden rows and deduplicate receipts', () => {
  const mine = post();
  const other = post({ id: 'other', designId: 'event-b' });
  assert.deepEqual(
    eventMonitoringPosts(
      [mine, other, mine, post({ id: 'hidden', hiddenAt: 'now' })],
      'event-a',
    ).map((p) => p.id),
    ['post'],
  );
  assert.equal(
    eventMonitoringPosts([mine], 'event-a', 'different-account').length,
    0,
  );
  assert.equal(
    eventMonitoringPosts([mine], 'event-a', '', ' supplied ').length,
    1,
  );
});

test('latest cumulative snapshots are not summed and missing metrics stay unknown', () => {
  const receipt = post({
    records: [
      {
        recordedAt: '2026-10-03T20:00:00Z',
        metrics: { impressions: 12, likes: 0, retweets: 3 },
      },
      {
        recordedAt: '2026-10-03T19:00:00Z',
        metrics: { impressions: 10, comments: 2 },
      },
    ],
  });
  assert.equal(monitoringMetric(receipt, 'impressions'), 12);
  assert.equal(monitoringMetric(receipt, 'likes'), 0);
  assert.equal(monitoringMetric(receipt, 'comments'), null);
  assert.equal(monitoringMetric(receipt, 'reposts'), 3);
  assert.equal(
    monitoringMetric({ ...receipt, status: 'unconfirmed' }, 'impressions'),
    null,
  );
});

test('comparison excludes another account/provider/format, sandbox, hidden and future posts', () => {
  const current = post();
  const previous = post({
    id: 'previous',
    designId: 'previous-event',
    publishedAt: '2026-10-02T12:00:00Z',
  });
  const incompatible = [
    post({
      ...previous,
      id: 'another-account',
      account: { ...previous.account, id: 'other' },
    }),
    post({
      ...previous,
      id: 'another-provider',
      account: { ...previous.account, provider: 'postproxy' },
    }),
    post({ ...previous, id: 'story', format: 'story' }),
    post({ ...previous, id: 'sandbox', sandbox: true }),
    post({ ...previous, id: 'hidden', hiddenAt: 'now' }),
    post({ id: 'future', publishedAt: '2026-10-04T12:00:00Z' }),
  ];
  assert.equal(previousMonitoringPost(current, incompatible), null);
  assert.equal(
    previousMonitoringPost(current, [...incompatible, previous]),
    previous,
  );
});

test('previous post selection preserves first ties, strict earlier times and input order', () => {
  const current = post();
  const older = post({ id: 'older', publishedAt: '2026-10-01T12:00:00Z' });
  const first = post({ id: 'first', publishedAt: '2026-10-02T12:00:00Z' });
  const tie = post({ id: 'tie', publishedAt: first.publishedAt });
  const sameTime = post({ id: 'same-time' });
  const invalid = post({ id: 'invalid', publishedAt: 'invalid' });
  const candidates = Object.freeze([older, first, tie, sameTime, invalid]);
  assert.equal(previousMonitoringPost(current, candidates), first);
  assert.deepEqual(
    candidates.map((row) => row.id),
    ['older', 'first', 'tie', 'same-time', 'invalid'],
  );
  assert.equal(previousMonitoringPost(current, [sameTime, invalid]), null);
  assert.equal(
    previousMonitoringPost({ ...current, publishedAt: 'invalid' }, candidates),
    null,
  );
  assert.equal(
    previousMonitoringPost({ ...current, status: 'scheduled' }, candidates),
    null,
  );
  assert.equal(previousMonitoringPost(current, []), null);
});

test('zero-baseline comparisons avoid infinite percent changes; unknown stays absent', () => {
  const current = post({
    records: [{ recordedAt: '2026-10-03', metrics: { likes: 2 } }],
  });
  const previous = post({
    records: [{ recordedAt: '2026-10-02', metrics: { likes: 0 } }],
  });
  assert.deepEqual(monitoringComparison(current, previous, 'likes'), {
    current: 2,
    previous: 0,
    difference: 2,
    percent: null,
  });
  assert.equal(monitoringComparison(current, previous, 'shares'), null);
});

test('receipt updates win by update time and keep analytics metrics and guests', () => {
  const analytics = {
    id: 'a',
    status: 'publishing',
    updatedAt: '2026-10-01T10:00:00.000Z',
    createdAt: '2026-10-01T09:00:00.000Z',
    records: [{ recordedAt: '2026-10-01T10:00:00.000Z', metrics: { likes: 4 } }],
    statsUnavailable: null,
    guests: { going: 2, checkedIn: 1 },
  };
  const [merged] = eventPostsWithReceipts(
    [analytics],
    [{ id: 'a', status: 'published', updatedAt: '2026-10-01T10:05:00.000Z', createdAt: analytics.createdAt }],
  );
  assert.equal(merged.status, 'published');
  assert.deepEqual(merged.guests, { going: 2, checkedIn: 1 });
  assert.equal(merged.records.length, 1);
  const [stale] = eventPostsWithReceipts(
    [analytics],
    [{ id: 'a', status: 'queued', updatedAt: '2026-10-01T09:30:00.000Z', createdAt: analytics.createdAt }],
  );
  assert.equal(stale.status, 'publishing');
  const upcoming = eventPostsWithReceipts([], [
    { id: 'b', status: 'scheduled', updatedAt: '2026-10-01T10:00:00.000Z', createdAt: '2026-10-01T10:00:00.000Z' },
  ]);
  assert.deepEqual(upcoming[0].records, []);
  assert.equal(upcoming[0].guests, null);
});

test('analytics cache keys separate exact event, account and search scopes while preserving legacy keys', () => {
  const range = { from: '2026-09-01', to: '2026-09-07' };
  const ownerWide = analyticsQuery(range, 'instagram', 'post');
  const scoped = analyticsQuery(range, 'instagram', 'post', undefined, {
    eventId: 'event-a',
    accountId: 'account-a',
    search: ' book & night ',
  });
  const query = new URL(scoped, 'https://local.test').searchParams;
  assert.equal(query.get('event'), 'event-a');
  assert.equal(query.get('account'), 'account-a');
  assert.equal(query.get('search'), 'book & night');
  assert.notEqual(scoped, ownerWide);
  assert.notEqual(
    scoped,
    analyticsQuery(range, 'instagram', 'post', undefined, {
      eventId: 'event-b',
      accountId: 'account-a',
      search: 'book & night',
    }),
  );
  assert.notEqual(
    scoped,
    analyticsQuery(range, 'instagram', 'post', undefined, {
      eventId: 'event-a',
      accountId: 'account-b',
      search: 'book & night',
    }),
  );
  assert.notEqual(
    scoped,
    analyticsQuery(range, 'instagram', 'post', undefined, {
      eventId: 'event-a',
      accountId: 'account-a',
      search: 'book',
    }),
  );
  assert.equal(
    new URL(ownerWide, 'https://local.test').searchParams.has('event'),
    false,
  );
});
