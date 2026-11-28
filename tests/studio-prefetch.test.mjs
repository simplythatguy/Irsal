import test from 'node:test';
import assert from 'node:assert/strict';
import {
  studioReadIntents,
  prefetchStudioReads,
  prefetchStudioChoices,
  isStudioPrefetchRead,
} from '../lib/studio-prefetch.ts';
import { ReadCache } from '../lib/read-cache.ts';
import { analyticsQuery } from '../lib/analytics-cache.ts';

test('organization settings prepare only the selected section in its exact organization scope', async () => {
  const base = '#settings/organizations/owned%20organization/';
  const cases = [
    ['teams', ['/api/teams?organizationId=owned%20organization']],
    ['accounts', ['/api/organization-defaults?organizationId=owned%20organization', '/api/accounts']],
    ['public', ['/api/organizers/owned%20organization']],
    ['payments', ['/api/organizers/owned%20organization/payments']],
    ['places?team=owned-team', ['/api/maps/config', '/api/saved-pins?organizationId=owned%20organization']],
    ['brand', []],
    ['unknown', []],
  ];
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET' });
    return Response.json({});
  };
  try {
    for (const [section, urls] of cases) {
      assert.deepEqual(studioReadIntents(base + section).map(({ url }) => url), urls);
      calls.length = 0;
      await prefetchStudioReads(new ReadCache(), base + section);
      assert.deepEqual(calls, urls.map((url) => ({ url, method: 'GET' })));
    }
  } finally {
    globalThis.fetch = original;
  }
});

test('secondary read buttons only accept supported relative list and detail endpoints', () => {
  for (const url of [
    '/api/publish?cursor=next',
    '/api/publish/id/comments?page=2&cursor=next',
    '/api/social/inbox?account=a&conversation=b&cursor=c',
    '/api/social/inbox/templates?account=a',
    '/api/social/audience?kind=contacts&account=a&skip=25',
    '/api/social/analytics?from=2026-09-01&to=2026-09-30',
    '/api/social/insights?days=7',
    '/api/campaigns/id/revisions',
  ])
    assert.equal(isStudioPrefetchRead(url), true, url);
  for (const url of [
    '/api/auth/sign-out',
    '/api/generate',
    '/api/publish/id',
    '/api/social/operations',
    '/api/social/media',
    '/api/social/inbox/send',
    'https://untrusted.test/api/publish',
  ])
    assert.equal(isStudioPrefetchRead(url), false, url);
});

test('returning to Performance prepares its restored period and filters', async () => {
  const previous = globalThis.fetch,
    calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    return Response.json({ posts: [], nextCursor: null });
  };
  try {
    const cache = new ReadCache();
    const range = { from: '2026-09-01', to: '2026-09-07' };
    cache.rememberState('view:analytics-range', range);
    cache.rememberState('view:analytics-platform', 'instagram');
    cache.rememberState('view:analytics-format', 'post');
    await prefetchStudioReads(cache, '#analytics/performance');
    assert.deepEqual(calls, [analyticsQuery(range, 'instagram', 'post')]);
  } finally {
    globalThis.fetch = previous;
  }
});

test('all asynchronous destinations prepare the exact receiving view keys', () => {
  const cases = [
    ['#settings/security', 'profile', '/api/auth/profile'],
    ['#accounts', '/api/accounts', '/api/accounts'],
    [
      '#publishing/activity?filter=attention',
      'activity:all:attention',
      '/api/publish?filter=attention',
    ],
    [
      '#publishing/activity?post=owned-post&section=comments',
      'comments:owned-post',
      '/api/publish/owned-post/comments?page=1',
    ],
    [
      '#publish/design-id?view=activity',
      'activity:design-id',
      '/api/publish?design=design-id',
    ],
    [
      '#audience/sequences?account=owned',
      '/api/social/audience?kind=sequences&skip=0&account=owned',
      '/api/social/audience?kind=sequences&skip=0&account=owned',
    ],
    [
      '#inbox?account=owned&conversation=thread',
      'inbox-thread:owned:thread',
      '/api/social/inbox?account=owned&conversation=thread',
    ],
    [
      '#analytics/accounts',
      '/api/social/insights?days=30',
      '/api/social/insights?days=30',
    ],
  ];
  for (const [hash, key, url] of cases)
    assert.ok(
      studioReadIntents(hash).some((i) => i.key === key && i.url === url),
      hash,
    );
  assert.equal(
    studioReadIntents('#publish/id?view=compose').some(
      (i) => i.result === 'activity',
    ),
    false,
  );
  assert.ok(
    studioReadIntents('#publishing/calendar?day=2026-09-27')[0].url.includes(
      'limit=100',
    ),
  );
});

test('unsupported destinations and action names never become speculative requests', () => {
  for (const hash of [
    '#delete/account',
    '#generate/design',
    '#auth/google',
    '#publish',
    '#campaigns',
    '#new',
    'https://untrusted.test/api/accounts',
  ])
    assert.deepEqual(studioReadIntents(hash), []);
  assert.equal(
    studioReadIntents('#publishing/activity?filter=delete')[0].url,
    '/api/publish?filter=all',
  );
  assert.ok(
    studioReadIntents(
      '#inbox?account=a%26b&conversation=c%2Fd',
    )[1].url.includes('account=a%26b&conversation=c%2Fd'),
  );
});

test('hover and focus coalesce pending reads, cache empty results, and cannot write', async () => {
  const previous = globalThis.fetch;
  const calls = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  globalThis.fetch = async (url, options) => {
    calls.push({ url, method: options?.method ?? 'GET' });
    await gate;
    return Response.json({ deliveries: [], nextCursor: null });
  };
  try {
    const cache = new ReadCache();
    const hover = prefetchStudioReads(
      cache,
      '#publishing/activity?filter=attention',
    );
    const focus = prefetchStudioReads(
      cache,
      '#publishing/activity?filter=attention',
    );
    await Promise.resolve();
    release();
    await Promise.all([hover, focus]);
    await prefetchStudioReads(cache, '#publishing/activity?filter=attention');
    assert.deepEqual(calls, [
      { url: '/api/publish?filter=attention', method: 'GET' },
    ]);
    assert.deepEqual(cache.peek('activity:all:attention'), {
      items: [],
      cursor: null,
    });
  } finally {
    globalThis.fetch = previous;
  }
});

test('native selector intent is bounded, deduplicated, read-only and reused on selection', async () => {
  const previous = globalThis.fetch,
    calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, method: options?.method ?? 'GET' });
    return Response.json({ accounts: [] });
  };
  try {
    const cache = new ReadCache();
    const urls = Array.from(
      { length: 12 },
      (_, i) => '/api/social/insights?days=30&account=' + i,
    );
    await Promise.all([
      prefetchStudioChoices(cache, [null, '/api/generate', ...urls, urls[0]]),
      prefetchStudioChoices(cache, urls),
    ]);
    await cache.read(urls[0], () => {
      throw Error('Selection should reuse the prepared result');
    });
    assert.equal(calls.length, 8);
    assert.ok(calls.every((call) => call.method === 'GET'));
    assert.deepEqual(
      calls.map((call) => call.url),
      urls.slice(0, 8),
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test('returning to Account insights and Contacts prepares their restored receiving reads', async () => {
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, method: options?.method ?? 'GET' });
    return Response.json({ accounts: [], items: [], daily: [] });
  };
  try {
    const cache = new ReadCache();
    cache.rememberState('view:insights-account', 'owned&account');
    cache.rememberState('view:insights-days', 7);
    cache.rememberState(
      'view:audience-search:contacts:owned&account',
      'saved search',
    );
    await prefetchStudioReads(cache, '#analytics/accounts');
    await prefetchStudioReads(
      cache,
      '#audience/contacts?account=owned%26account',
    );
    const insights = '/api/social/insights?days=7&account=owned%26account';
    const contacts =
      '/api/social/audience?kind=contacts&skip=0&account=owned%26account&search=saved+search';
    assert.deepEqual(calls, [
      { url: insights, method: 'GET' },
      { url: contacts, method: 'GET' },
    ]);
    await cache.read(insights, () => {
      throw Error('Insights should already be ready');
    });
    await cache.read(contacts, () => {
      throw Error('Contacts should already be ready');
    });
  } finally {
    globalThis.fetch = previous;
  }
});

test('event Monitoring navigation warms only the exact restored event/account/search query', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    return Response.json({ posts: [], nextCursor: null });
  });
  const cache = new ReadCache();
  cache.rememberState('view:monitoring-period', '90');
  cache.rememberState('view:monitoring-account:event-a', 'account-a');
  cache.rememberState('view:monitoring-search:event-a', 'needle');
  await prefetchStudioReads(cache, '#analytics/posts?event=event-a');
  assert.equal(calls.length, 2);
  const query = new URL(calls[0], 'https://local.test').searchParams;
  const upcoming = new URL(calls[1], 'https://local.test').searchParams;
  assert.equal(upcoming.get('design'), 'event-a');
  assert.equal(upcoming.get('filter'), 'scheduled');
  assert.equal(query.get('event'), 'event-a');
  assert.equal(query.get('account'), 'account-a');
  assert.equal(query.get('search'), 'needle');
  assert.equal(
    studioReadIntents('#analytics/posts?event=event-a')[0].url.includes(
      'event=event-a',
    ),
    true,
  );
});

test('Plan Notes and Guests Form prepare their exact critical GET keys in parallel', async () => {
  const previous = globalThis.fetch;
  const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const calls = [],
    pending = [];
  globalThis.fetch = (url, options) => {
    calls.push({ url, method: options?.method ?? 'GET' });
    return new Promise((resolve) =>
      pending.push(() =>
        resolve(Response.json({ document: { layers: [] }, deliveries: [] })),
      ),
    );
  };
  try {
    for (const [hash, required] of [
      [
        '#plan/' + eventId + '?view=notes',
        ['/plan', '/registration', '/guests'],
      ],
      [
        '#guests/' + eventId + '?view=form',
        ['/guests', '/registration', '/ticketing'],
      ],
    ]) {
      calls.length = pending.length = 0;
      const cache = new ReadCache();
      const prepared = prefetchStudioReads(cache, hash);
      await new Promise((resolve) => setImmediate(resolve));
      for (const suffix of required)
        assert.ok(
          calls.some((call) => call.url === '/api/events/' + eventId + suffix),
          suffix,
        );
      assert.ok(calls.every((call) => call.method === 'GET'));
      pending.forEach((resolve) => resolve());
      await prepared;
      for (const suffix of required)
        assert.notEqual(
          cache.peek('/api/events/' + eventId + suffix),
          undefined,
        );
    }
  } finally {
    globalThis.fetch = previous;
  }
});

test('Guests preparation restores the exact list, Orders and Reports cache keys without writes', async () => {
  const previous = globalThis.fetch,
    calls = [];
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  globalThis.fetch = async (url, options) => {
    calls.push(url);
    assert.equal(options?.method ?? 'GET', 'GET');
    return Response.json({ deliveries: [] });
  };
  try {
    const cache = new ReadCache();
    cache.rememberState('event-guests-context:' + id, {
      committedSearch: 'Nora',
      filter: 'going',
      cursor: 'next',
    });
    cache.rememberState('event-reports-version', 4);
    await prefetchStudioReads(cache, '#guests/' + id + '?view=orders');
    assert.ok(
      calls.includes(
        '/api/events/' + id + '/guests?search=Nora&status=going&cursor=next',
      ),
    );
    assert.ok(
      calls.includes(
        '/api/events/' +
          id +
          '/orders?scope=event&search=&page=1&refundRequests=all&version=4',
      ),
    );
    assert.ok(!calls.includes('/api/events/' + id + '/guests'));
    calls.length = 0;
    cache.rememberState('event-report-filters:' + id, {
      scope: 'organization',
      from: '2026-10-01',
      to: '2026-10-13',
    });
    await prefetchStudioReads(cache, '#guests/' + id + '?view=reports');
    assert.ok(
      calls.includes(
        '/api/events/' +
          id +
          '/reports?scope=organization&from=2026-10-01&to=2026-10-13&version=4',
      ),
    );
    calls.length = 0;
    cache.rememberState('event-report-view:' + id, 'payments');
    cache.rememberState('event-finance-filters:' + id, {
      scope: 'workspace',
      mode: 'test',
      from: '',
      to: '',
    });
    await prefetchStudioReads(cache, '#guests/' + id + '?view=reports');
    assert.ok(
      calls.includes(
        '/api/events/' +
          id +
          '/finance?scope=workspace&mode=test&from=&to=&page=1&version=4',
      ),
    );
  } finally {
    globalThis.fetch = previous;
  }
});

test('Monitoring nested views warm Inbox or restored Contacts keys without fetching Posts', async () => {
  const previous = globalThis.fetch,
    calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    return Response.json({ deliveries: [] });
  };
  try {
    const cache = new ReadCache();
    await prefetchStudioReads(cache, '#analytics/inbox?event=owned-event');
    assert.deepEqual(calls, ['/api/social/inbox?status=active']);
    calls.length = 0;
    cache.rememberState('view:audience-search:contacts:', 'Nora');
    await prefetchStudioReads(cache, '#analytics/contacts?event=owned-event');
    assert.deepEqual(calls, [
      '/api/social/audience?kind=contacts&skip=0&search=Nora',
    ]);
  } finally {
    globalThis.fetch = previous;
  }
});

test('Manage prepares the reads its row values use', async () => {
  const { studioReadIntents } = await import('../lib/studio-prefetch.ts');
  const id = '5335df38-4062-4d0b-9ec4-5042c70e0239';
  assert.deepEqual(
    studioReadIntents('#event/' + id + '/manage').map((intent) => intent.url),
    ['registration', 'ticketing', 'plan', 'guests'].map((part) => '/api/events/' + id + '/' + part),
  );
});
