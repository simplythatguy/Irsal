import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';

registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith('.') &&
      !context.parentURL?.includes('/node_modules/') &&
      !extname(specifier)
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const { blankCampaign } = await import('../lib/document.ts');
const { ReadCache } = await import('../lib/read-cache.ts');
const { runStudioAgent } = await import('../lib/studio-agent.ts');
const { executeWorkspaceCommand } =
  await import('../lib/workspace-agent-adapter.ts');
const { executeLibraryCommand } =
  await import('../lib/library-agent-adapter.ts');

const organizationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sourceId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const env = {
  OPENAI_API_KEY: 'fixture',
  WORKOS_COOKIE_PASSWORD: 'test-only-secret-that-is-longer-than-32-characters',
};
const organization = {
  id: organizationId,
  name: 'Library',
  revision: 1,
  archived: false,
};
const source = {
  id: sourceId,
  organizationId,
  teamId: null,
  revision: 1,
  label: 'Library entrance',
  address: { label: 'Library', lat: 53.5, lng: -113.5 },
  lat: 53.5,
  lng: -113.5,
};
const createOrganization = { action: 'create_organization', name: 'Calgary' };
const createTeam = { action: 'create_team', organizationId, name: 'Calgary' };
const savePlace = {
  action: 'save_place',
  place: {
    organizationId,
    teamId: null,
    label: 'Calgary',
    sourceId,
  },
};
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
};

function fixture(t) {
  let event = {
    ...blankCampaign('Book club', organizationId),
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    revision: 2,
    messages: [
      {
        id: 'user-turn',
        role: 'user',
        text: 'Create an organization named Calgary',
      },
    ],
  };
  const created = [];
  const calls = [];
  const modelCalls = [];
  let transportHook;
  let afterCreate;
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    const request = { url, method, body };
    calls.push(request);
    const override = await transportHook?.(request);
    if (override) return override;
    if (method === 'GET' && url === '/api/workspace')
      return Response.json({
        campaigns: [
          organization,
          ...created.filter((row) => row.url === '/api/campaign-groups'),
        ],
        designs: [event],
      });
    if (method === 'GET' && url === '/api/campaign-groups/' + organizationId)
      return Response.json(organization);
    if (method === 'GET' && url === '/api/saved-pins/' + sourceId)
      return Response.json(source);
    if (
      method === 'POST' &&
      ['/api/campaign-groups', '/api/teams', '/api/saved-pins'].includes(url)
    ) {
      const row = { ...body, id: crypto.randomUUID(), revision: 1, url };
      // The write commits before its response can be lost.
      created.push(row);
      await afterCreate?.(request, row);
      return Response.json(row);
    }
    assert.fail(`Unexpected native/network request: ${method} ${url}`);
  });
  const context = {
    cache: new ReadCache(2),
    getCampaign: () => event,
    assertActive: () => {},
    change: () => assert.fail('Creation must not change the current event'),
    save: () => assert.fail('Creation must not save the current event'),
    refreshWorkspace: () => {},
  };
  let reply;
  let result;
  const next = async (args, tool = 'manage_workspace', expected = 'command') => {
    reply = await runStudioAgent(
      reply
        ? {
            kind: 'resume',
            eventId: event.id,
            revision: event.revision,
            continuation: reply.continuation,
            operationId: reply.command.operationId,
            confirmed: false,
            result,
          }
        : {
            kind: 'start',
            eventId: event.id,
            revision: event.revision,
            userMessageId: event.messages.at(-1).id,
            capabilities: [
              'manage_workspace',
              'read_workspace',
              'manage_library',
            ],
          },
      {
        ownerId: 'owner',
        event,
        env,
        request: async (url, init) => {
          assert.equal(url, 'https://api.openai.com/v1/responses');
          modelCalls.push(JSON.parse(init.body));
          return Response.json({
            status: 'completed',
            output: [
              {
                type: 'function_call',
                call_id: 'call-' + modelCalls.length,
                name: tool,
                arguments: JSON.stringify(args),
              },
            ],
          });
        },
      },
    );
    assert.equal(reply.status, expected);
    if (expected !== 'command') return reply;
    assert.equal(reply.command.requiresConfirmation, false);
    return reply.command;
  };
  const execute = async (command) => {
    result = await (
      command.tool === 'manage_library'
        ? executeLibraryCommand
        : executeWorkspaceCommand
    )(
      command,
      { confirmed: false, signal: new AbortController().signal },
      context,
    );
    return result;
  };
  return {
    context,
    created,
    calls,
    modelCalls,
    next,
    execute,
    afterCreate: (fn) => (afterCreate = fn),
    hook: (fn) => (transportHook = fn),
    newMessage: (text) => {
      event = {
        ...event,
        revision: event.revision + 1,
        messages: [
          ...event.messages,
          { id: crypto.randomUUID(), role: 'user', text },
        ],
      };
      reply = undefined;
      result = undefined;
    },
  };
}

test('lost organization response blocks new operation IDs and argument/action variations in the same actual agent turn', async (t) => {
  const f = fixture(t);
  f.afterCreate(() => {
    if (f.created.length === 1) throw Error('Response lost after commit');
  });
  const first = await f.next(createOrganization);
  const lost = await f.execute(first);
  assert.equal(lost.status, 'failed');
  assert.equal(f.created.length, 1);
  assert.deepEqual(await f.execute(first), lost);

  // A same-name read is useful evidence, but cannot identify which request created it.
  const read = await f.execute(
    await f.next({ section: 'organizations' }, 'read_workspace'),
  );
  assert.equal(read.status, 'completed');
  assert.equal(
    read.data.rows.find((row) => row.id === f.created[0].id).name,
    'Calgary',
  );
  f.context.cache.invalidatePrefix('/api/');
  for (let index = 0; index < 8; index++)
    f.context.cache.remember('evict:' + index, index);
  const ids = new Set([first.operationId]);
  for (const [tool, args] of [
    ['manage_workspace', { ...createOrganization, name: 'Calgary team' }],
    ['manage_workspace', createTeam],
    ['manage_library', savePlace],
  ]) {
    const command = await f.next(args, tool);
    assert.equal(command.userMessageId, first.userMessageId);
    assert.ok(!ids.has(command.operationId));
    ids.add(command.operationId);
    const blocked = await f.execute(command);
    assert.equal(blocked.status, 'unavailable', blocked.summary);
    assert.match(blocked.summary, /not confirmed/);
    assert.equal(f.created.length, 1);
  }
  // After a different action, an identical creation retry still reaches the
  // native fence under a new operation ID and stays blocked.
  const retry = await f.next(createOrganization);
  assert.ok(!ids.has(retry.operationId));
  assert.equal(retry.userMessageId, first.userMessageId);
  const retryResult = await f.execute(retry);
  assert.equal(retryResult.status, 'unavailable');
  assert.equal(f.created.length, 1);
  // Repeating that exact failed action immediately ends the turn instead of
  // brute-forcing another dispatch.
  const stopped = await f.next(createOrganization, 'manage_workspace', 'completed');
  assert.match(stopped.text, /stopped repeating the failed action/);
  assert.equal(f.calls.filter((call) => call.method === 'POST').length, 1);
  assert.equal(f.modelCalls.length, 7);
});

test('a new explicit saved user message can create directly after an ambiguous creation', async (t) => {
  const f = fixture(t);
  f.afterCreate(() => {
    throw Error('Response lost after commit');
  });
  const first = await f.next(createOrganization);
  assert.equal((await f.execute(first)).status, 'failed');
  f.newMessage(
    'I checked the saved organizations. Create another organization named Calgary.',
  );
  f.afterCreate(undefined);
  const second = await f.next(createOrganization);
  assert.notEqual(second.userMessageId, first.userMessageId);
  assert.notEqual(second.operationId, first.operationId);
  const result = await f.execute(second);
  assert.equal(result.status, 'completed', result.summary);
  assert.equal(f.created.length, 2);
  assert.equal(result.data.id, f.created[1].id);
});

test('preparation and final target-check failures allow a corrected same-turn creation without claiming ambiguity', async (t) => {
  for (const phase of ['prepare', 'check'])
    await t.test(phase, async (t) => {
      const f = fixture(t);
      let reads = 0;
      f.hook(({ url, method }) => {
        if (
          method !== 'GET' ||
          url !== '/api/campaign-groups/' + organizationId
        )
          return;
        reads++;
        if (phase === 'prepare') throw Error('Preflight read unavailable');
        return Response.json({ ...organization, revision: reads });
      });
      const first = await f.next(createTeam);
      const failed = await f.execute(first);
      assert.equal(failed.status, 'failed');
      assert.doesNotMatch(
        failed.summary,
        /may.*saved|not.*replay|already.*dispatched/,
      );
      assert.equal(f.created.length, 0);
      assert.equal(f.calls.filter((call) => call.method === 'POST').length, 0);
      f.hook(undefined);
      const corrected = await f.next({ ...createTeam, name: 'Edmonton' });
      assert.equal(corrected.userMessageId, first.userMessageId);
      assert.notEqual(corrected.operationId, first.operationId);
      const result = await f.execute(corrected);
      assert.equal(result.status, 'completed', result.summary);
      assert.equal(f.created.length, 1);
    });
});

test('successful creations retain direct multi-action continuation and exact-operation replay', async (t) => {
  const f = fixture(t);
  for (const [tool, args] of [
    ['manage_workspace', createOrganization],
    ['manage_workspace', createTeam],
    ['manage_library', savePlace],
  ]) {
    const command = await f.next(args, tool);
    const result = await f.execute(command);
    assert.equal(result.status, 'completed', result.summary);
    assert.deepEqual(await f.execute(command), result);
  }
  assert.equal(f.created.length, 3);
});

test('ambiguous team and place creations also fence creation across native adapter families', async (t) => {
  for (const [tool, args] of [
    ['manage_workspace', createTeam],
    ['manage_library', savePlace],
  ])
    await t.test(args.action, async (t) => {
      const f = fixture(t);
      f.afterCreate(() => {
        throw Error('Response lost after commit');
      });
      assert.equal(
        (await f.execute(await f.next(args, tool))).status,
        'failed',
      );
      assert.equal(f.created.length, 1);
      const blocked = await f.execute(await f.next(createOrganization));
      assert.equal(blocked.status, 'unavailable', blocked.summary);
      assert.equal(f.created.length, 1);
    });
});

test('different operation IDs that finish async preflight together cannot dispatch a second pending creation', async (t) => {
  const f = fixture(t);
  const dispatched = deferred();
  const release = deferred();
  f.afterCreate(async () => {
    dispatched.resolve();
    await release.promise;
    throw Error('Response lost after commit');
  });
  const first = await f.next(createTeam);
  const second = {
    ...first,
    operationId: crypto.randomUUID(),
    args: { ...createTeam, name: 'Edmonton' },
  };
  const pending = Promise.all([f.execute(first), f.execute(second)]);
  try {
    await dispatched.promise;
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(f.created.length, 1);
  } finally {
    release.resolve();
    const results = await pending;
    assert.deepEqual(results.map((result) => result.status).sort(), [
      'failed',
      'unavailable',
    ]);
  }
  assert.equal(f.created.length, 1);
});
