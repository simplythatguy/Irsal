/* Inject with the shared preview's evaluate tool AFTER normal WorkOS sign-in.
 * No auth endpoints are mocked. Every external/database write is intercepted.
 * Reload the document to remove the fixtures. See work/studio-redesign evidence. */
(() => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname))
    throw Error('Local UI verification only');
  if (window.__studioQA) throw Error('Reload before installing fixtures again');
  const realFetch = window.fetch.bind(window);
  const stamp = new Date().toISOString();
  const account = {
    id: 'fixture-ig',
    profileId: 'fixture-ig',
    groupId: 'fixture-group',
    provider: 'zernio',
    platform: 'instagram',
    name: 'Fixture · Campus events',
    connectionName: 'Fixture · Campus events',
    status: 'active',
    placementId: null,
  };
  const other = {
    ...account,
    id: 'fixture-wa',
    profileId: 'fixture-wa',
    platform: 'whatsapp',
    name: 'Fixture · WhatsApp sandbox',
    sandbox: true,
  };
  const makePost = (n, status) => ({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    batchId: `00000000-0000-4000-8001-${String(n).padStart(12, '0')}`,
    designId: null,
    designName:
      'Fixture · ' +
      [
        'Open house',
        'Volunteer welcome',
        'Autumn gathering',
        'Community lunch',
      ][n - 1],
    campaignName: 'Fixture project',
    label: 'Announcement',
    account,
    format: 'post',
    caption: 'Simulated UI verification. No post is sent.',
    media: [],
    options: {},
    status,
    scheduledAt:
      status === 'scheduled'
        ? new Date(Date.now() + 86400000 * n).toISOString()
        : null,
    createdAt: stamp,
    updatedAt: stamp,
    publishedAt: status === 'published' ? stamp : null,
    permalink: null,
    error:
      status === 'failed' ? 'Reconnect this account before retrying.' : null,
    sandbox: true,
    canRetry: status === 'failed',
    canCancel: status === 'scheduled',
    canDelete: false,
    canHide: false,
    hiddenAt: null,
    deletionSource: null,
    lastCheckedAt: stamp,
    records:
      status === 'published'
        ? [
            {
              recordedAt: stamp,
              metrics: { impressions: 1240, likes: 38 },
              raw: {},
            },
          ]
        : [],
    statsUnavailable: null,
  });
  const posts = [
    makePost(1, 'failed'),
    makePost(2, 'scheduled'),
    makePost(3, 'published'),
    makePost(4, 'queued'),
  ];
  const conversations = [
    {
      id: 'fixture-thread-a',
      accountId: account.id,
      platform: 'instagram',
      name: 'Fixture · Alex with a very long contact name for wrapping',
      preview: 'Is registration still open for the weekend event?',
      updatedAt: stamp,
      unread: 3,
      status: 'active',
      sandbox: true,
    },
    {
      id: 'fixture-thread-b',
      accountId: account.id,
      platform: 'instagram',
      name: 'Fixture · Morgan',
      preview: 'Thank you for the event details.',
      updatedAt: stamp,
      unread: 0,
      status: 'active',
      sandbox: true,
    },
    {
      id: 'fixture-thread-wa',
      accountId: other.id,
      platform: 'whatsapp',
      name: 'Fixture · WhatsApp test',
      preview: 'Sandbox reply',
      updatedAt: stamp,
      unread: 1,
      status: 'active',
      sandbox: true,
    },
  ];
  const state = (window.__studioQA = {
    scenario: 'populated',
    delay: 0,
    failPath: '',
    sendMode: 'unconfirmed',
    writes: [],
    reads: [],
    operations: {},
    audience: {},
    posts,
    conversations,
    assertNavigation() {
      const controls = [
        ...document.querySelectorAll(
          '.studio-destinations a,.nav-account-link,.nav-profile-trigger',
        ),
      ].filter((e) => e.getClientRects().length);
      for (const label of [
        'Overview',
        'Projects',
        'Publishing',
        'Inbox',
        'Audience',
        'Performance',
        'Connected accounts',
      ])
        if (!controls.some((e) => e.getAttribute('aria-label') === label))
          throw Error('Missing destination: ' + label);
      return controls.map((e) => {
        const r = e.getBoundingClientRect();
        const x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        const inView = y >= 0 && y < innerHeight;
        const hit = inView ? e.contains(document.elementFromPoint(x, y)) : null;
        if (inView && !hit)
          throw Error('Blocked pointer: ' + e.getAttribute('aria-label'));
        if (r.height < 40) throw Error('Small target');
        return { label: e.getAttribute('aria-label'), hit };
      });
    },
    assertCalendarContext() {
      const day = new URLSearchParams(location.hash.split('?')[1]).get('day');
      const expected = day || new Date().toLocaleDateString('en-CA');
      const selected = document.querySelector(
        '.social-calendar-grid button[aria-pressed=true] time',
      )?.dateTime;
      if (selected !== expected)
        throw Error('Calendar selection did not follow browser history');
      return { selected, expected };
    },
    assertNoOverflow() {
      const width = document.documentElement.clientWidth;
      const offenders = [...document.querySelectorAll('main *')]
        .filter((e) => {
          const r = e.getBoundingClientRect(),
            s = getComputedStyle(e);
          return (
            r.width > 0 &&
            r.left >= 0 &&
            r.right > width + 2 &&
            s.position !== 'absolute' &&
            s.position !== 'fixed' &&
            s.visibility !== 'hidden'
          );
        })
        .map((e) => ({ tag: e.tagName, class: e.className }));
      if (offenders.length) throw Error(JSON.stringify(offenders.slice(0, 8)));
      return { width, pass: true };
    },
  });
  const json = (value, status = 200) => Response.json(value, { status });
  window.fetch = async (input, init = {}) => {
    const url = new URL(
      typeof input === 'string' ? input : input.url,
      location.origin,
    );
    const method = (
      init.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/'))
      return realFetch(input, init);
    if (method !== 'GET' && method !== 'HEAD') {
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
      state.writes.push({ path: url.pathname, method, body });
      if (state.delay) await new Promise((r) => setTimeout(r, state.delay));
      if (url.pathname === '/api/social/inbox') {
        const result = {
          requestId: body.requestId,
          status: state.sendMode,
          error:
            state.sendMode === 'unconfirmed'
              ? 'Simulated interruption. Check the saved receipt.'
              : null,
        };
        state.operations[body.requestId] = result;
        return json(result);
      }
      if (url.pathname.startsWith('/api/publish/')) {
        const p = posts.find((p) => p.id === url.pathname.split('/').at(-1));
        if (!p) return json({ error: 'Fixture not found' }, 404);
        if (body.action === 'dismiss') {
          p.attentionDismissedAt ??= new Date().toISOString();
          p.updatedAt = new Date().toISOString();
          return json({ delivery: { ...p } });
        }
        p.status =
          body.action === 'cancel'
            ? 'cancelled'
            : body.action === 'retry'
              ? 'queued'
              : p.status;
        p.error = null;
        p.canRetry = false;
        return json({ delivery: { ...p } });
      }
      if (url.pathname === '/api/social/audience') {
        if (body.kind)
          state.audience[body.kind] = [
            {
              id: 'fixture-created',
              name: body.name,
              status: 'draft',
              preview: body.message ?? '',
              tags: [],
              email: body.email ?? '',
              company: '',
              notes: '',
              subscribed: false,
              blocked: false,
              counts: {},
              scheduledAt: null,
              updatedAt: stamp,
            },
          ];
        const r = {
          requestId: body.requestId,
          status: 'accepted',
          error: null,
        };
        state.operations[body.requestId] = r;
        return json(r);
      }
      return json({ error: 'Write blocked by the local browser fixture' }, 409);
    }
    if (!/^\/api\/(publish|accounts|social\/)/.test(url.pathname))
      return realFetch(input, init);
    state.reads.push(url.pathname + url.search);
    if (state.delay) await new Promise((r) => setTimeout(r, state.delay));
    if (state.failPath && url.pathname.startsWith(state.failPath))
      return json({ error: 'Simulated connection failure' }, 503);
    const empty = state.scenario === 'empty';
    if (url.pathname === '/api/accounts')
      return json({
        provider: 'zernio',
        configured: true,
        publishing: true,
        sandbox: true,
        accounts: empty ? [] : [account],
        connections: [],
      });
    if (url.pathname === '/api/publish') {
      const f = url.searchParams.get('filter');
      return json({
        deliveries: empty
          ? []
          : posts.filter((p) =>
              f === 'attention'
                ? !p.attentionDismissedAt &&
                  (['failed', 'unconfirmed'].includes(p.status) || !!p.error)
                : f === 'scheduled'
                  ? ['scheduled', 'queued', 'publishing'].includes(p.status)
                  : f === 'published'
                    ? p.status === 'published'
                    : f === 'deleted'
                      ? p.status === 'deleted'
                      : true,
            ),
        updates: [],
        nextCursor: null,
      });
    }
    if (url.pathname.startsWith('/api/publish/'))
      return json({
        delivery: posts.find((p) => p.id === url.pathname.split('/').at(-1)),
      });
    if (url.pathname === '/api/social/analytics')
      return json({
        posts: empty ? [] : posts,
        nextCursor: null,
        sandbox: true,
        refreshing: false,
      });
    if (url.pathname.startsWith('/api/social/operations/'))
      return state.operations[url.pathname.split('/').at(-1)]
        ? json(state.operations[url.pathname.split('/').at(-1)])
        : json({ error: 'Not found' }, 404);
    if (url.pathname === '/api/social/inbox/templates')
      return json({
        templates: [
          {
            name: 'fixture_approved',
            language: 'en',
            category: 'UTILITY',
            preview: 'Simulated event reminder',
            variables: [],
          },
        ],
      });
    if (url.pathname === '/api/social/inbox') {
      const id = url.searchParams.get('conversation'),
        a = url.searchParams.get('account') ?? account.id;
      if (id) {
        const c = conversations.find((c) => c.id === id && c.accountId === a);
        if (!c) return json({ error: 'Conversation not found' }, 404);
        return json({
          conversation: c,
          messages: [
            {
              id: 'incoming-' + id,
              text: c.preview,
              direction: 'incoming',
              createdAt: stamp,
              status: 'read',
              deleted: false,
              attachments: [],
            },
          ],
          nextCursor: null,
          canReply: true,
          replyUnavailable: null,
          operations: Object.values(state.operations),
        });
      }
      return json({
        accounts: empty ? [] : [account, other],
        conversations: empty
          ? []
          : conversations.filter(
              (c) =>
                c.accountId === a &&
                c.status === (url.searchParams.get('status') ?? 'active'),
            ),
        warnings: [],
        nextCursor: null,
      });
    }
    if (url.pathname === '/api/social/audience') {
      const kind = url.searchParams.get('kind') ?? 'contacts';
      if (url.searchParams.has('id'))
        return json({
          item: {
            id: 'fixture-workflow',
            name: 'Fixture · Existing event handoff',
            status: 'active',
            counts: { totalRuns: 4 },
            tags: [],
            notes: '',
            subscribed: false,
            blocked: false,
          },
          reviewHash: 'a'.repeat(64),
          message: '',
          steps: [],
          recipients: [],
          logs: [{ id: 'run', status: 'completed', at: stamp, error: '' }],
          nextSkip: null,
        });
      const item = {
        id: 'fixture-workflow',
        name: 'Fixture · Existing event handoff',
        status: 'active',
        preview: 'Event handoff',
        tags: [],
        email: '',
        company: '',
        notes: '',
        subscribed: false,
        blocked: false,
        counts: { totalRuns: 4 },
        scheduledAt: null,
        updatedAt: stamp,
      };
      return json({
        accounts: empty ? [] : [account, other],
        accountId: url.searchParams.get('account') ?? account.id,
        items: empty
          ? []
          : (state.audience[kind] ?? (kind === 'workflows' ? [item] : [])),
        nextSkip: null,
      });
    }
    if (url.pathname.startsWith('/api/social/audience/'))
      return json({
        item: {
          id: 'fixture-workflow',
          name: 'Fixture · Existing event handoff',
          status: 'active',
          counts: {},
          tags: [],
        },
        reviewHash: 'a'.repeat(64),
        message: '',
        steps: [],
        recipients: [],
        logs: [{ id: 'run', status: 'completed', at: stamp, error: '' }],
        nextSkip: null,
      });
    return json({ error: 'Unavailable in this simulated capability' }, 503);
  };
  const label = document.createElement('div');
  label.id = 'studio-fixture-label';
  label.textContent = 'Simulated UI test data · writes intercepted';
  label.style.cssText =
    'position:fixed;bottom:6px;left:50%;transform:translateX(-50%);z-index:9999;background:#fff;color:#555;border:1px solid #ddd;padding:4px 10px;border-radius:8px;font:11px system-ui;pointer-events:none;white-space:nowrap';
  document.body.append(label);
  return 'Fixtures installed after authentication. All writes intercepted.';
})();
