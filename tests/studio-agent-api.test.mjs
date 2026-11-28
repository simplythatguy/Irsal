import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/studio-agent-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    const url = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.')
        ? new URL(specifier, context.parentURL)
        : null;
    if (url) {
      if (!extname(url.pathname)) url.pathname += '.ts';
      if (
        ['server', 'auth'].some((name) =>
          url.pathname.endsWith('/lib/' + name + '.ts'),
        )
      )
        return {
          url: new URL('./fixtures/studio-agent-transport.mjs', import.meta.url)
            .href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(url)))
        return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { runAsUser } = await import('../lib/request-user.ts');
const { blankCampaign } = await import('../lib/document.ts');
const assistant = await import('../app/api/studio-agent/route.ts');
const voice = await import('../app/api/voice/session/route.ts');
const webSearch = await import('../app/api/studio-agent/search/route.ts');
const handoff = await import('../app/api/voice/handoff/route.ts');
const navigation = await import('../app/api/voice/navigation/route.ts');
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const other = {
  id: 'team',
  email: 'team@example.test',
  workosId: 'workos_team',
};
const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const organizationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const foreignEventId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const foreignOrganizationId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const input = {
  kind: 'start',
  eventId,
  revision: 1,
  userMessageId: 'first-message',
  capabilities: [],
};
const request = (path, body, origin = 'https://irsal.test') =>
  new Request(`https://irsal.test/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.env = {};
  state.limits = [];
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('No provider calls allowed');
  };
  t.after(async () => {
    globalThis.fetch = nativeFetch;
    state.db = null;
    state.env = {};
    await pg.close();
  });
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES ($1,'owner','Owner','2026-10-03'),($2,'team','Foreign','2026-10-03')",
    [organizationId, foreignOrganizationId],
  );
  for (const [id, group, user] of [
    [eventId, organizationId, owner],
    [foreignEventId, foreignOrganizationId, other],
  ]) {
    const event = {
      ...blankCampaign('Book club', group),
      id,
      revision: 1,
      messages: [{ id: 'first-message', role: 'user', text: 'Hello' }],
    };
    await pg.query(
      "INSERT INTO campaigns(id,owner_id,group_id,name,payload,revision,updated_at) VALUES($1,$2,$3,$4,$5,1,'2026-10-03')",
      [id, user.id, group, event.name, JSON.stringify(event)],
    );
  }
  return pg;
}

test('assistant and voice authenticate, reject cross-origin writes, and cannot expose another owners Event', async (t) => {
  await setup(t);
  assert.equal(
    (await assistant.POST(request('studio-agent', input))).status,
    401,
  );
  assert.equal((await voice.GET(request('voice/session'))).status, 401);
  assert.equal((await assistant.GET(request('studio-agent'))).status, 401);
  const asOwner = (fn) => runAsUser(owner, fn);
  assert.equal(
    (
      await asOwner(() =>
        assistant.POST(request('studio-agent', input, 'https://attacker.test')),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await asOwner(() =>
        assistant.POST(
          request('studio-agent', { ...input, eventId: foreignEventId }),
        ),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await asOwner(() =>
        voice.POST(
          request('voice/session', {
            eventId: foreignEventId,
            sdp: 'fixture-offer-sdp',
          }),
        ),
      )
    ).status,
    404,
  );
  const unavailable = await asOwner(() => voice.GET(request('voice/session')));
  assert.equal(unavailable.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await unavailable.json()).available, false);
});

test('saved owned Event routes call mocked providers, rate-limit independently, and reject archived organizations', async (t) => {
  const pg = await setup(t);
  state.env = {
    OPENAI_API_KEY: 'fixture-key',
    WORKOS_COOKIE_PASSWORD: 'fixture-secret-that-is-at-least-32-characters',
  };
  const capability = await runAsUser(owner, () =>
    assistant.GET(request('studio-agent')),
  );
  assert.deepEqual(await capability.json(), { available: true });
  const combined = await runAsUser(owner, () =>
    voice.GET(request('voice/session')),
  );
  assert.deepEqual(await combined.json(), {
    assistantAvailable: true,
    available: true,
    provider: 'live',
    model: 'gpt-live-1',
    voice: 'marin',
  });
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    if (url.endsWith('/responses'))
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [
              { type: 'output_text', text: 'Hello from your event assistant.' },
            ],
          },
        ],
      });
    assert.match(url, /\/live\/sessions$/);
    return Response.json({
      session: { id: 'live-session-one' },
      transport: { type: 'webrtc', sdp: 'fixture-answer-sdp' },
    });
  };
  const response = await runAsUser(owner, () =>
    assistant.POST(request('studio-agent', input)),
  );
  assert.equal(response.status, 200);
  assert.equal(
    (await response.json()).text,
    'Hello from your event assistant.',
  );
  const token = await runAsUser(owner, () =>
    voice.POST(request('voice/session', { eventId, sdp: 'fixture-offer-sdp' })),
  );
  assert.equal(token.status, 200);
  assert.deepEqual(await token.json(), {
    sdp: 'fixture-answer-sdp',
    model: 'gpt-live-1',
  });
  assert.deepEqual(
    state.limits.map((limit) => limit.slice(1)),
    [
      [120, 3600],
      [20, 3600],
    ],
  );
  assert.equal(calls, 2);
  const draftToken = await runAsUser(owner, () =>
    voice.POST(
      request('voice/session', { eventId: 'draft', sdp: 'fixture-offer-sdp' }),
    ),
  );
  assert.equal(draftToken.status, 200);
  await pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [
    organizationId,
  ]);
  assert.equal(
    (
      await runAsUser(owner, () =>
        assistant.POST(request('studio-agent', input)),
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await runAsUser(owner, () =>
        voice.POST(
          request('voice/session', { eventId, sdp: 'fixture-offer-sdp' }),
        ),
      )
    ).status,
    404,
  );
  assert.equal(calls, 3);
});

test('web research and human contact require an active owned event and exact saved source', async (t) => {
  await setup(t);
  const input = { eventId, revision: 1, userMessageId: 'first-message', query: 'Find public event-planning guidance' };
  const contactRequest = (id) => request('voice/handoff?eventId=' + id);
  assert.equal((await webSearch.POST(request('studio-agent/search', input))).status, 401);
  assert.equal((await handoff.GET(contactRequest(eventId))).status, 401);
  const asOwner = (fn) => runAsUser(owner, fn);
  assert.equal((await asOwner(() => webSearch.POST(request('studio-agent/search', { ...input, eventId: foreignEventId })))).status, 404);
  assert.equal((await asOwner(() => handoff.GET(contactRequest(foreignEventId)))).status, 404);
  assert.equal((await asOwner(() => webSearch.POST(request('studio-agent/search', { ...input, revision: 2 })))).status, 409);
  assert.equal((await asOwner(() => webSearch.POST(request('studio-agent/search', { ...input, userMessageId: 'unknown' })))).status, 409);
  assert.equal((await asOwner(() => webSearch.POST(request('studio-agent/search', input, 'https://foreign.test')))).status, 403);
  const missing = await asOwner(() => handoff.GET(contactRequest(eventId)));
  assert.deepEqual(await missing.json(), { available: false, reason: 'The team support phone number is not configured in this environment.' });
  state.env = { STUDIO_HUMAN_NAME: 'Team support', STUDIO_HUMAN_PHONE: '+15551234567', XAI_API_KEY: 'fixture-xai-key' };
  const contact = await asOwner(() => handoff.GET(contactRequest(eventId)));
  assert.equal(contact.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await contact.json(), { available: true, name: 'Team support', phone: '+15551234567' });
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.x.ai/v1/responses');
    assert.equal(JSON.parse(init.body).input[1].content, input.query);
    return Response.json({ status: 'completed', output: [
      { type: 'web_search_call', status: 'completed', action: { type: 'search', query: input.query, sources: [{ type: 'url', url: 'https://example.test/guide' }] } },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Public event guide.' }] },
    ] });
  };
  const found = await asOwner(() => webSearch.POST(request('studio-agent/search', input)));
  assert.equal(found.status, 200);
  assert.equal(found.headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await found.json()).text, 'Public event guide.');
  assert.deepEqual(state.limits.at(-1), ['studio-web-search:owner', 40, 3600]);
});

test('managed Grok voice status identifies the configured agent without a provider call', async (t) => {
  await setup(t);
  state.env = {
    OPENAI_API_KEY: 'fixture-key',
    WORKOS_COOKIE_PASSWORD: 'fixture-secret-that-is-at-least-32-characters',
    XAI_API_KEY: 'fixture-xai-key',
    XAI_AGENT_ID: 'agent_3AgXCi93KsMammKy',
  };
  const response = await runAsUser(owner, () => voice.GET(request('voice/session')));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await response.json(), {
    assistantAvailable: true,
    available: true,
    provider: 'grok',
    agentId: 'agent_3AgXCi93KsMammKy',
  });
});

test('grok voice mints ephemeral tokens by default and keeps live sdp fallback', async (t) => {
  await setup(t);
  state.env = {
    OPENAI_API_KEY: 'fixture-key',
    WORKOS_COOKIE_PASSWORD: 'fixture-secret-that-is-at-least-32-characters',
    XAI_API_KEY: 'fixture-xai-key',
  };
  const asOwner = (fn) => runAsUser(owner, fn);
  const combined = await asOwner(() => voice.GET(request('voice/session')));
  assert.deepEqual(await combined.json(), {
    assistantAvailable: true,
    available: true,
    provider: 'grok',
    model: 'grok-voice-latest',
    voice: 'carina',
  });
  globalThis.fetch = async (url, init) => {
    if (url === 'https://api.x.ai/v1/realtime/client_secrets') {
      assert.equal(init.headers.Authorization, 'Bearer fixture-xai-key');
      assert.deepEqual(JSON.parse(init.body), { expires_after: { seconds: 300 } });
      return Response.json({ value: 'fixture-ephemeral-token', expires_at: 1900000000 });
    }
    assert.match(url, /\/live\/sessions$/);
    return Response.json({
      session: { id: 'live-session-one' },
      transport: { type: 'webrtc', sdp: 'fixture-answer-sdp' },
    });
  };
  const grant = await asOwner(() => voice.POST(request('voice/session', { eventId })));
  assert.equal(grant.status, 200);
  const granted = await grant.json();
  assert.equal(granted.provider, 'grok');
  assert.equal(granted.token, 'fixture-ephemeral-token');
  assert.equal(granted.model, 'grok-voice-latest');
  assert.equal(granted.voice, 'carina');
  assert.match(granted.url, /wss:\/\/api\.x\.ai\/v1\/realtime/);
  assert.match(granted.instructions, /continuous spoken assistant/);
  assert.ok(!JSON.stringify(granted).includes('fixture-xai-key'));
  const fallback = await asOwner(() =>
    voice.POST(request('voice/session', { eventId, sdp: 'fixture-offer-sdp' })),
  );
  assert.equal(fallback.status, 200);
  assert.deepEqual(await fallback.json(), {
    sdp: 'fixture-answer-sdp',
    model: 'gpt-live-1',
  });
});

test('archived event route exposes only current-event restore while voice, foreign owners and archived organizations remain blocked', async (t) => {
  const pg = await setup(t);
  state.env = {
    OPENAI_API_KEY: 'fixture-key',
    WORKOS_COOKIE_PASSWORD: 'fixture-secret-that-is-at-least-32-characters',
  };
  const saved = {
    ...blankCampaign('Book club', organizationId),
    id: eventId,
    revision: 2,
    archived: true,
    messages: [
      { id: 'first-message', role: 'user', text: 'Restore this event' },
    ],
  };
  await pg.query('UPDATE campaigns SET payload=$1,revision=2 WHERE id=$2', [
    JSON.stringify(saved),
    eventId,
  ]);
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    calls++;
    const body = JSON.parse(init.body);
    assert.deepEqual(
      body.tools.map((tool) => tool.name),
      ['read_event', 'manage_workspace'],
    );
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'function_call',
          id: 'restore-call',
          call_id: 'restore-one',
          name: 'manage_workspace',
          arguments: JSON.stringify({
            action: 'restore_event',
            targetId: eventId,
          }),
        },
      ],
    });
  };
  const start = {
    ...input,
    revision: 2,
    capabilities: [
      'manage_workspace',
      'generate_poster',
      'submit_share',
      'settings_choice',
    ],
  };
  const response = await runAsUser(owner, () =>
    assistant.POST(request('studio-agent', start)),
  );
  assert.equal(response.status, 200);
  const reply = await response.json();
  assert.equal(reply.command.args.action, 'restore_event');
  assert.equal(
    (
      await runAsUser(owner, () =>
        voice.POST(
          request('voice/session', { eventId, sdp: 'fixture-offer-sdp' }),
        ),
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await runAsUser(other, () =>
        assistant.POST(request('studio-agent', start)),
      )
    ).status,
    404,
  );
  await pg.query('UPDATE campaigns SET payload=$1,revision=3 WHERE id=$2', [
    JSON.stringify({ ...saved, archived: false, revision: 3 }),
    eventId,
  ]);
  const resume = {
    kind: 'resume',
    eventId,
    revision: 3,
    continuation: reply.continuation,
    operationId: reply.command.operationId,
    result: { status: 'completed', summary: 'Restored.' },
  };
  const finished = await runAsUser(owner, () =>
    assistant.POST(request('studio-agent', resume)),
  );
  assert.equal(finished.status, 200);
  assert.equal((await finished.json()).text, 'Restored Book club.');
  assert.equal(calls, 1);
  await pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [
    organizationId,
  ]);
  assert.equal(
    (
      await runAsUser(owner, () =>
        assistant.POST(request('studio-agent', { ...start, revision: 3 })),
      )
    ).status,
    404,
  );
  assert.equal(calls, 1);
});

test('voice navigation is authenticated, origin-checked, bounded and owner-rate-limited without reading or saving an event', async (t) => {
  const previousFetch = globalThis.fetch,
    previousEnv = state.env,
    previousDb = state.db;
  state.env = { OPENAI_API_KEY: 'fixture-key', TYPESAFE_MODE: 'off' };
  state.db = {
    prepare() {
      throw Error('Navigation must not query event records.');
    },
  };
  state.limits = [];
  let requests = 0;
  globalThis.fetch = async (url, init) => {
    requests++;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(init.body);
    assert.deepEqual(JSON.parse(body.input[0].content[0].text), {
      text: 'Take me to the outline of the event',
      currentDestination: 'chat',
    });
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [
            { type: 'output_text', text: '{"destination":"plan.run-of-show"}' },
          ],
        },
      ],
    });
  };
  t.after(() => {
    globalThis.fetch = previousFetch;
    state.env = previousEnv;
    state.db = previousDb;
  });
  const input = {
    text: 'Take me to the outline of the event',
    currentDestination: 'chat',
  };
  assert.equal(
    (await navigation.POST(request('voice/navigation', input))).status,
    401,
  );
  assert.equal(
    (
      await runAsUser(owner, () =>
        navigation.POST(
          request('voice/navigation', input, 'https://foreign.example'),
        ),
      )
    ).status,
    403,
  );
  for (const invalid of [
    { ...input, eventId },
    { ...input, url: '#settings/account' },
    { ...input, text: 'x'.repeat(2001) },
    { ...input, currentDestination: 'settings.automation' },
  ])
    assert.equal(
      (
        await runAsUser(owner, () =>
          navigation.POST(request('voice/navigation', invalid)),
        )
      ).status,
      400,
    );
  assert.equal(requests, 0);
  assert.deepEqual(state.limits, []);
  const response = await runAsUser(owner, () =>
    navigation.POST(request('voice/navigation', input)),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { destination: 'plan.run-of-show' });
  assert.deepEqual(state.limits, [
    ['studio-voice-navigation:owner', 200, 3600],
  ]);
  assert.equal(requests, 1);
});
