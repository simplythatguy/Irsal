import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !/\.[cm]?[jt]s$/.test(specifier) &&
      existsSync(new URL(specifier + '.ts', context.parentURL))
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const {
  needsDeliveryAttention,
  isUpcomingDelivery,
  overviewMetrics,
  recentStudioDesigns,
  activityRows,
} = await import('../lib/studio-overview.ts');

test('queued and ambiguous deliveries never become published or disappear from attention', () => {
  for (const status of [
    'queued',
    'submitting',
    'scheduled',
    'publishing',
    'retrying',
    'cancelling',
  ])
    assert.equal(isUpcomingDelivery({ status }), true);
  for (const status of [
    'published',
    'failed',
    'unconfirmed',
    'cancelled',
    'deleted',
  ])
    assert.equal(isUpcomingDelivery({ status }), false);
  assert.equal(needsDeliveryAttention({ status: 'unconfirmed' }), true);
  assert.equal(
    needsDeliveryAttention({
      status: 'deleting',
      error: 'Deletion not confirmed',
    }),
    true,
  );
  assert.equal(
    needsDeliveryAttention({ status: 'failed', hiddenAt: '2026-09-26' }),
    false,
  );
});
test('dismissed delivery alerts leave attention without changing delivery state', () => {
  for (const status of ['failed', 'unconfirmed', 'deleting']) {
    const receipt = { status, error: 'Needs review', hiddenAt: null };
    assert.equal(needsDeliveryAttention(receipt), true);
    assert.equal(
      needsDeliveryAttention({
        ...receipt,
        attentionDismissedAt: '2026-10-15T00:00:00.000Z',
      }),
      false,
    );
  }
  assert.equal(
    isUpcomingDelivery({
      status: 'scheduled',
      attentionDismissedAt: '2026-10-15T00:00:00.000Z',
    }),
    true,
  );
});
test('overview metrics keep unknowns missing, use latest snapshots and separate sandbox data', () => {
  const post = {
    status: 'published',
    sandbox: false,
    records: [
      { recordedAt: '2026-09-25', metrics: { impressions: 20 } },
      { recordedAt: '2026-09-26', metrics: { impressions: 30, likes: 0 } },
    ],
  };
  const simulated = {
    ...post,
    sandbox: true,
    records: [{ recordedAt: '2026-09-26', metrics: { impressions: 900 } }],
  };
  const metrics = overviewMetrics(
    [post, simulated, { status: 'published', sandbox: false, records: [] }],
    false,
  );
  assert.equal(metrics[0].value, 30);
  assert.equal(metrics[0].reported, 1);
  assert.equal(metrics[0].total, 2);
  assert.equal(metrics[1].value, 0);
  assert.equal(metrics[2].value, null);
  assert.equal(overviewMetrics([simulated], true)[0].value, 900);
});
test('recent work includes resumable drafts and excludes archived projects without mutating the index', () => {
  const designs = [
    { id: 'old', campaignId: 'p', updated_at: '2026-09-24' },
    { id: 'draft', draft: 1, campaignId: 'p', updated_at: '2026-09-26' },
    { id: 'archived', campaignId: 'a', updated_at: '2026-09-27' },
  ];
  assert.deepEqual(
    recentStudioDesigns({
      designs,
      campaigns: [{ id: 'p' }, { id: 'a', archived: 1 }],
    }).map((d) => d.id),
    ['draft', 'old'],
  );
  assert.equal(designs[0].id, 'old');
});

const post = (id, designId, designName, platform = 'x', status = 'published') => ({
  id,
  designId,
  designName,
  status,
  account: { id: 'acct-' + platform, platform, name: 'Sandbox' },
});

const at = (delivery, publishedAt) => ({ ...delivery, publishedAt });

test('every Activity row is one event, so a row never puts two events under one poster', () => {
  const day = [
    post('a', 'e1', 'Rooftop Jazz Night'),
    post('b', 'e2', 'Rooftop Jazz Night'),
    post('c', 'e3', 'Supper Club'),
    post('d', 'e1', 'Rooftop Jazz Night', 'linkedin'),
    post('e', 'e3', 'Supper Club', 'x', 'failed'),
  ];
  assert.deepEqual(
    activityRows(day).map((row) => row.map((d) => d.id)),
    [['a', 'd'], ['b'], ['c', 'e']],
  );
});

test('a row leads with its newest post, whichever order the view lists the day in', () => {
  const early = at(post('a', 'e1', 'Jazz'), '2026-11-01T08:18:00Z');
  const late = at(post('b', 'e1', 'Jazz', 'linkedin'), '2026-11-01T08:20:00Z');
  assert.equal(activityRows([early, late])[0][0].id, 'b');
  assert.equal(activityRows([late, early])[0][0].id, 'b');
});
