import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { StudioAgentSession } from '../lib/studio-agent-client.ts';
import { runStudioAgent } from '../lib/studio-agent.ts';
import { STUDIO_ASSISTANT_SCOPE_INSTRUCTIONS } from '../lib/studio-assistant-scope.ts';
import { blankCampaign } from '../lib/document.ts';
import {
  studioAgentRunsFromJournal,
  studioAgentJournalEntrySchema,
} from '../lib/studio-agent-runs.ts';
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
const {
  appendStudioAgentJournal,
  claimStudioAgentChild,
  claimStudioAgentChildStep,
  readStudioAgentJournal,
  stopStudioAgentRun,
} = await import('../lib/studio-agent-run-store.ts');
const { runAsUser } = await import('../lib/request-user.ts');
const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const orgId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const messageId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const firstChild = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const secondChild = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const operationId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const env = {
  OPENAI_API_KEY: 'fixture',
  WORKOS_COOKIE_PASSWORD: 'fixture-only-secret-longer-than-thirty-two-chars',
};
const saved = () => ({
  ...blankCampaign('Book club', orgId),
  id: eventId,
  revision: 2,
  messages: [
    {
      id: messageId,
      role: 'user',
      text: 'Compare the promotion and guest preparation.',
      source: 'voice',
    },
  ],
});
const start = {
  kind: 'start',
  eventId,
  revision: 2,
  userMessageId: messageId,
  capabilities: [
    'delegate_tasks',
    'read_workspace',
    'read_event_operations',
    'read_monitoring',
  ],
};
const message = (text) => ({
  status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
});
const call = (name, args) => ({
  status: 'completed',
  output: [
    {
      type: 'function_call',
      name,
      arguments: JSON.stringify(args),
      call_id: 'call-' + name,
    },
  ],
});
const tasks = [
  { name: 'Promotion', instruction: 'Check the saved promotion facts.' },
  { name: 'Guests', instruction: 'Check the guest preparation facts.' },
];
const context = (request, extra = {}) => ({
  event: saved(),
  ownerId: 'owner',
  env,
  request,
  claimChild: async () => {},
  claimChildStep: async () => {},
  ...extra,
});
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('delegation makes independent real transport calls, preserves voice source, and keeps child transcripts outside campaign saves', async () => {
  let campaign = saved();
  const calls = [],
    journal = [],
    snapshots = [],
    savedMessages = [];
  const request = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    if (body.instructions.includes('You are a read-only subagent')) {
      if (!body.input.some((item) => item.type === 'function_call_output'))
        return Response.json(call('read_event', { section: 'overview' }));
      return Response.json(
        message(
          body.input.find((item) => item.role === 'user').content +
            ' Findings ready.',
        ),
      );
    }
    if (!body.input.some((item) => item.type === 'function_call_output'))
      return Response.json(call('delegate_tasks', { tasks }));
    return Response.json(message('Both subagents reviewed the saved facts.'));
  };
  const session = new StudioAgentSession(
    {
      eventId,
      getContext: async () => ({
        eventId,
        revision: campaign.revision,
        capabilities: start.capabilities,
      }),
      appendMessages: async (messages) => {
        savedMessages.push(...messages);
        campaign = {
          ...campaign,
          messages: [
            ...(campaign.messages ?? []).filter(
              (item) => !messages.some((added) => added.id === item.id),
            ),
            ...messages,
          ],
        };
      },
      execute: async () => {
        throw new Error('No native mutation expected.');
      },
    },
    (snapshot) => snapshots.push(snapshot),
    async (url, init) => {
      assert.equal(url, '/api/studio-agent');
      return Response.json(
        await runStudioAgent(JSON.parse(init.body), {
          ...context(request),
          event: campaign,
          signal: init.signal,
          journal: async (entry) => journal.push(entry),
          claimChild: async (entry) => journal.push(entry),
        }),
      );
    },
  );
  const reply = await session.send(campaign.messages[0].text, {
    source: 'voice',
    messageId,
  });
  assert.equal(reply, 'Both subagents reviewed the saved facts.');
  assert.equal(
    calls.length,
    6,
    'Two parent requests and two distinct two-request child loops',
  );
  for (const body of calls) {
    assert.ok(
      body.instructions.startsWith(STUDIO_ASSISTANT_SCOPE_INSTRUCTIONS),
      'Parent, signed continuation and child loops all send the shared topic boundary',
    );
    assert.doesNotMatch(
      body.instructions,
      /general Studio assistant|Help naturally with general questions|Plain general help/,
    );
    assert.equal(body.model, 'gpt-6-luna');
    assert.equal(body.reasoning.effort, 'low');
    assert.equal(body.service_tier, 'fast');
  }
  const children = snapshots.at(-1).runs[0].children;
  assert.equal(children.length, 2);
  assert.ok(
    children.every(
      (child) =>
        child.status === 'completed' &&
        child.messages.length === 2 &&
        child.messages.every((item) => item.source === 'voice'),
    ),
  );
  assert.ok(
    children.every((child) =>
      child.tools.some((tool) => tool.tool === 'read_event'),
    ),
  );
  assert.equal(
    savedMessages.length,
    2,
    'Only original user and parent reply are campaign messages',
  );
  const reloaded = studioAgentRunsFromJournal(journal);
  assert.equal(reloaded[0].status, 'completed');
  assert.equal(reloaded[0].children[0].messages[1].role, 'assistant');
  assert.ok(
    journal.every(
      (entry) => studioAgentJournalEntrySchema.safeParse(entry).success,
    ),
  );
  assert.ok(!JSON.stringify(journal).includes('authorization'));
  assert.ok(!JSON.stringify(journal).includes('encrypted_content'));
});

test('signed children bind owner, event, saved root user and source revision and cannot delegate or mutate', async () => {
  const delegated = await runStudioAgent(
    start,
    context(async () =>
      Response.json(call('delegate_tasks', { tasks: [tasks[0]] })),
    ),
  );
  assert.equal(delegated.status, 'command');
  const authorization = delegated.delegations[0].authorization;
  const child = { kind: 'child_start', eventId, revision: 2, authorization };
  let dispatched = 0;
  const never = async () => {
    dispatched++;
    throw new Error('Provider must not dispatch');
  };
  await assert.rejects(
    runStudioAgent(
      { ...child, authorization: authorization + 'x' },
      context(never),
    ),
    /authorization is invalid/,
  );
  await assert.rejects(
    runStudioAgent(child, context(never, { ownerId: 'foreign' })),
    /expired or changed/,
  );
  await assert.rejects(
    runStudioAgent(
      { ...child, revision: 3 },
      context(never, { event: { ...saved(), revision: 3 } }),
    ),
    /expired or changed/,
  );
  await assert.rejects(
    runStudioAgent(
      child,
      context(never, {
        event: {
          ...saved(),
          messages: [{ id: 'new-message', role: 'user', text: 'New turn' }],
        },
      }),
    ),
    /expired or changed/,
  );
  assert.equal(dispatched, 0);
  for (const tool of ['delegate_tasks', 'generate_poster']) {
    await assert.rejects(
      runStudioAgent(
        child,
        context(async (_url, init) => {
          const advertised = JSON.parse(init.body).tools.map(
            (item) => item.name,
          );
          assert.ok(advertised.includes('read_event_operations'));
          assert.ok(
            !advertised.includes('generate_poster') &&
              !advertised.includes('delegate_tasks'),
          );
          return Response.json(
            call(
              tool,
              tool === 'delegate_tasks'
                ? { tasks: [tasks[0]] }
                : {
                    mode: 'new',
                    instruction: 'Anything',
                    sourceCanvasId: null,
                    format: null,
                  },
            ),
          );
        }),
      ),
      /unavailable action/,
    );
  }
});

test('the parent cannot exceed three children by requesting another batch in its continuation', async () => {
  const first = await runStudioAgent(
    start,
    context(async () =>
      Response.json(
        call('delegate_tasks', {
          tasks: [
            ...tasks,
            { name: 'Third', instruction: 'Check one more fact.' },
          ],
        }),
      ),
    ),
  );
  let rounds = 0;
  const result = await runStudioAgent(
    {
      kind: 'resume',
      eventId,
      revision: 2,
      continuation: first.continuation,
      operationId: first.command.operationId,
      result: { status: 'completed', summary: 'All three finished.' },
    },
    context(async (_url, init) => {
      const body = JSON.parse(init.body);
      if (++rounds === 1)
        return Response.json(call('delegate_tasks', { tasks: [tasks[0]] }));
      assert.match(
        JSON.stringify(body.input),
        /At most three read-only subagents/,
      );
      return Response.json(
        message('The three existing results are sufficient.'),
      );
    }),
  );
  assert.equal(result.status, 'completed');
  assert.equal(rounds, 2);
});

test('validated clarification, turn limit, and provider failures persist truthful terminal entries; rejected success never enters tools', async () => {
  for (const mode of ['clarification', 'limit', 'failure']) {
    const entries = [];
    const ctx = context(
      async () => {
        if (mode === 'failure') throw new Error('Offline provider failure');
        return Response.json(
          mode === 'clarification'
            ? call('generate_poster', {
                mode: 'new',
                instruction: 'Use exact text',
                sourceCanvasId: null,
                format: null,
              })
            : call('read_event', { section: 'overview' }),
        );
      },
      { journal: async (entry) => entries.push(entry) },
    );
    if (mode === 'failure')
      await assert.rejects(
        runStudioAgent(start, ctx),
        /Offline provider failure/,
      );
    else {
      const first = await runStudioAgent(
        {
          ...start,
          capabilities: mode === 'clarification' ? ['generate_poster'] : [],
        },
        ctx,
      );
      if (mode === 'clarification')
        await runStudioAgent(
          {
            kind: 'resume',
            eventId,
            revision: 2,
            continuation: first.continuation,
            operationId: first.command.operationId,
            result: {
              status: 'needs_confirmation',
              summary: 'Which exact wording?',
            },
          },
          ctx,
        );
      else assert.equal(first.status, 'completed');
    }
    assert.equal(
      studioAgentRunsFromJournal(entries)[0].status,
      mode === 'failure' ? 'error' : 'completed',
    );
  }
  const entries = [];
  const ctx = context(
    async () =>
      Response.json(
        call('submit_share', {
          draftId: eventId,
          action: 'publish',
          scheduledAt: null,
          timeZone: null,
        }),
      ),
    { journal: async (entry) => entries.push(entry) },
  );
  const first = await runStudioAgent(
    { ...start, capabilities: ['submit_share'] },
    ctx,
  );
  assert.equal(first.status, 'command', JSON.stringify(first));
  await assert.rejects(
    runStudioAgent(
      {
        kind: 'resume',
        eventId,
        revision: 2,
        continuation: first.continuation,
        operationId: first.command.operationId,
        result: {
          status: 'accepted',
          summary: 'Fabricated publishing success',
        },
        confirmed: false,
      },
      ctx,
    ),
    /concrete Chat confirmation/,
  );
  assert.ok(
    !entries.some(
      (entry) => entry.kind === 'tool' && entry.activity.status === 'accepted',
    ),
  );
  assert.ok(!JSON.stringify(entries).includes('Fabricated publishing success'));
});

function clientFixture() {
  const pending = new Map(),
    snapshots = [],
    messages = [],
    requests = [];
  const delegations = tasks.map((task, index) => ({
    ...task,
    id: index ? secondChild : firstChild,
    authorization: 'signed-' + index,
  }));
  const session = new StudioAgentSession(
    {
      eventId,
      getContext: async () => ({
        eventId,
        revision: 2,
        capabilities: ['delegate_tasks'],
      }),
      appendMessages: async (items) => messages.push(...items),
      execute: async () => {
        throw new Error('Children cannot mutate.');
      },
    },
    (snapshot) => snapshots.push(snapshot),
    async (_url, init) => {
      const input = JSON.parse(init.body);
      requests.push(input);
      if (input.kind === 'start')
        return Response.json({
          status: 'command',
          continuation: 'signed-parent',
          delegations,
          command: {
            eventId,
            revision: 2,
            userMessageId: messageId,
            operationId,
            requiresConfirmation: false,
            tool: 'delegate_tasks',
            args: { tasks },
          },
        });
      if (input.kind === 'resume')
        return Response.json({
          status: 'completed',
          text: 'Parent summary.',
          canvasIds: [],
          backgroundWork: false,
        });
      return new Promise((resolve, reject) => {
        pending.set(input.authorization, {
          resolve: (text) =>
            resolve(
              Response.json({
                status: 'completed',
                text,
                canvasIds: [],
                backgroundWork: false,
              }),
            ),
          signal: init.signal,
        });
        init.signal.addEventListener(
          'abort',
          () => reject(new DOMException('Stopped', 'AbortError')),
          { once: true },
        );
      });
    },
  );
  return { session, pending, snapshots, messages, requests };
}
test('the browser session completes a productive multi-part turn through the real signed dispatcher', async () => {
  const current = saved();
  const native = [],
    messages = [],
    snapshots = [];
  let providerCalls = 0;
  const ctx = context(
    async () => {
      providerCalls++;
      return Response.json(
        providerCalls <= 12
          ? call(
              'manage_event_operations',
              {
                operation: {
                  action: 'upsert_task',
                  fields: { title: `Task ${providerCalls}` },
                },
              },
              `task-${providerCalls}`,
            )
          : message('Saved all 12 tasks.'),
      );
    },
    { event: current },
  );
  const session = new StudioAgentSession(
    {
      eventId,
      getContext: async () => ({
        eventId,
        revision: 2,
        capabilities: ['manage_event_operations'],
      }),
      appendMessages: async (items) => messages.push(...items),
      execute: async (command) => {
        native.push(command.args.operation.fields.title);
        return { status: 'completed', summary: 'Saved task.' };
      },
    },
    (snapshot) => snapshots.push(snapshot),
    async (_url, init) =>
      Response.json(await runStudioAgent(JSON.parse(init.body), ctx)),
  );
  assert.equal(
    await session.send(current.messages[0].text, { messageId }),
    'Saved all 12 tasks.',
  );
  assert.deepEqual(
    native,
    Array.from({ length: 12 }, (_, index) => `Task ${index + 1}`),
  );
  assert.equal(providerCalls, 13);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].text, 'Saved all 12 tasks.');
  assert.equal(snapshots.at(-1).busy, false);
});
test('the browser caps an endless command stream with a visible error and Stop works after eight actions', async () => {
  for (const mode of ['limit', 'stop']) {
    const snapshots = [],
      messages = [];
    let executed = 0;
    const session = new StudioAgentSession(
      {
        eventId,
        getContext: async () => ({
          eventId,
          revision: 2,
          capabilities: ['manage_event_operations'],
        }),
        appendMessages: async (items) => messages.push(...items),
        execute: async () => {
          executed++;
          if (mode === 'stop' && executed === 10) session.stop();
          return { status: 'completed', summary: 'Saved task.' };
        },
      },
      (snapshot) => snapshots.push(snapshot),
      async () =>
        Response.json({
          status: 'command',
          continuation: 'fixture',
          command: {
            eventId,
            revision: 2,
            userMessageId: messageId,
            operationId: crypto.randomUUID(),
            requiresConfirmation: false,
            tool: 'manage_event_operations',
            args: {
              operation: {
                action: 'upsert_task',
                fields: { title: 'New task' },
              },
            },
          },
        }),
    );
    assert.equal(
      await session.send('Prepare my checklist.', { messageId }),
      null,
    );
    assert.equal(executed, mode === 'limit' ? 32 : 10);
    assert.equal(messages.length, 1, 'No completion reply is invented.');
    assert.equal(snapshots.at(-1).busy, false);
    if (mode === 'limit') {
      assert.match(snapshots.at(-1).error, /action limit/);
      assert.equal(snapshots.at(-1).runs[0].status, 'error');
    } else assert.equal(snapshots.at(-1).runs[0].status, 'stopped');
  }
});
test('one child Stop leaves its sibling running and gives the parent a truthful stopped summary', async () => {
  const f = clientFixture();
  const send = f.session.send('Use two subagents', {
    messageId,
    source: 'voice',
  });
  await tick();
  f.session.stopChild(firstChild);
  await tick();
  assert.equal(f.pending.get('signed-0').signal.aborted, true);
  assert.equal(f.pending.get('signed-1').signal.aborted, false);
  f.pending.get('signed-1').resolve('The sibling completed.');
  assert.equal(await send, 'Parent summary.');
  const children = f.snapshots.at(-1).runs[0].children;
  assert.deepEqual(
    children.map((child) => child.status),
    ['stopped', 'completed'],
  );
  assert.match(f.requests.at(-1).result.summary, /Subagent stopped/);
  assert.equal(f.messages.length, 2);
});
test('parent Stop aborts both children, blocks summaries and reload marks unfinished runs Interrupted', async () => {
  const f = clientFixture();
  const send = f.session.send('Use two subagents', { messageId });
  await tick();
  f.session.stop();
  assert.equal(await send, null);
  assert.ok([...f.pending.values()].every((entry) => entry.signal.aborted));
  assert.equal(f.messages.length, 1);
  assert.equal(f.snapshots.at(-1).runs[0].status, 'stopped');
  const at = new Date().toISOString();
  const interrupted = studioAgentRunsFromJournal([
    {
      kind: 'run_started',
      id: 'root',
      eventId,
      runId: messageId,
      source: 'voice',
      at,
    },
    {
      kind: 'child_started',
      id: 'child',
      eventId,
      runId: messageId,
      agentId: firstChild,
      name: 'Reader',
      instruction: 'Read facts',
      source: 'voice',
      at,
    },
  ]);
  assert.equal(interrupted[0].status, 'interrupted');
  assert.equal(interrupted[0].children[0].status, 'interrupted');
});

test('append-only run storage is owner scoped, idempotent, revision independent, and cascades with event deletion', async (t) => {
  const { pg, db } = await testDatabase();
  state.db = db;
  t.after(async () => {
    state.db = null;
    await pg.close();
  });
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Books','2026-10-12')",
    [orgId],
  );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,group_id,name,payload,revision,updated_at) VALUES($1,'owner',$2,'Book club',$3,2,'2026-10-12')",
    [eventId, orgId, JSON.stringify(saved())],
  );
  const owner = {
    id: 'owner',
    email: 'owner@example.test',
    workosId: 'workos_owner',
  };
  const foreign = {
    id: 'team',
    email: 'team@example.test',
    workosId: 'workos_team',
  };
  const entry = {
    kind: 'run_started',
    id: messageId + ':start',
    eventId,
    runId: messageId,
    source: 'voice',
    at: new Date().toISOString(),
  };
  await runAsUser(owner, async () => {
    await appendStudioAgentJournal(entry);
    await appendStudioAgentJournal(entry);
  });
  assert.equal(
    (await pg.query('SELECT count(*) FROM studio_agent_run_entries')).rows[0]
      .count,
    1,
  );
  assert.equal(
    (await pg.query('SELECT revision FROM campaigns WHERE id=$1', [eventId]))
      .rows[0].revision,
    2,
  );
  const child = (id) => ({
    kind: 'child_started',
    id: id + ':start',
    eventId,
    runId: messageId,
    agentId: id,
    name: 'Reader',
    instruction: 'Check facts',
    source: 'voice',
    at: entry.at,
  });
  await runAsUser(owner, () => claimStudioAgentChild(child(firstChild)));
  await assert.rejects(
    runAsUser(owner, () => claimStudioAgentChild(child(firstChild))),
    /already ran/,
  );
  await runAsUser(owner, () => claimStudioAgentChild(child(secondChild)));
  const step = {
    kind: 'child_step',
    id: firstChild + ':step:' + operationId,
    eventId,
    runId: messageId,
    agentId: firstChild,
    operationId,
    at: entry.at,
  };
  await runAsUser(owner, () => claimStudioAgentChildStep(step));
  await assert.rejects(
    runAsUser(owner, () => claimStudioAgentChildStep(step)),
    /step already ran/,
  );
  await runAsUser(owner, () => claimStudioAgentChild(child(operationId)));
  await assert.rejects(
    runAsUser(owner, () =>
      claimStudioAgentChild(child('11111111-1111-4111-8111-111111111111')),
    ),
    /three-subagent limit/,
  );
  await assert.rejects(
    runAsUser(foreign, () => readStudioAgentJournal(eventId)),
    /Event not found/,
  );
  await assert.rejects(
    runAsUser(foreign, () =>
      appendStudioAgentJournal({ ...entry, id: 'foreign' }),
    ),
    /Event not found/,
  );
  await runAsUser(owner, () => stopStudioAgentRun(eventId, messageId));
  const page = await runAsUser(owner, () => readStudioAgentJournal(eventId));
  assert.equal(studioAgentRunsFromJournal(page.entries)[0].status, 'stopped');
  await assert.rejects(
    runAsUser(owner, () => readStudioAgentJournal(eventId, 'invalid')),
    /Invalid assistant history cursor/,
  );
  const migration = await readFile(
    new URL('../db/postgres/0019_studio_agent_runs.sql', import.meta.url),
    'utf8',
  );
  await pg.exec('CREATE ROLE irsal_local_runtime');
  await pg.exec(migration.slice(migration.indexOf('REVOKE ALL')));
  await pg.exec('SET ROLE irsal_local_runtime');
  assert.ok(
    (await pg.query('SELECT * FROM studio_agent_run_entries')).rows.length > 0,
  );
  for (const sql of [
    'UPDATE studio_agent_run_entries SET entry_id=entry_id',
    'DELETE FROM studio_agent_run_entries',
    'TRUNCATE studio_agent_run_entries',
  ])
    await assert.rejects(pg.exec(sql), /permission denied/);
  await pg.exec('RESET ROLE');
  await pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  assert.equal(
    (await pg.query('SELECT count(*) FROM studio_agent_run_entries')).rows[0]
      .count,
    0,
  );
});

test('durable child admission and continuation claims reject replay and stopped or changed sources before paid calls', async (t) => {
  const { pg, db } = await testDatabase();
  state.db = db;
  t.after(async () => {
    state.db = null;
    await pg.close();
  });
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Books','2026-10-12')",
    [orgId],
  );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,group_id,name,payload,revision,updated_at) VALUES($1,'owner',$2,'Book club',$3,2,'2026-10-12')",
    [eventId, orgId, JSON.stringify(saved())],
  );
  const owner = {
    id: 'owner',
    email: 'owner@example.test',
    workosId: 'workos_owner',
  };
  let paid = 0;
  const transport = async (_url, init) => {
    paid++;
    const body = JSON.parse(init.body);
    if (!body.instructions.includes('You are a read-only subagent'))
      return Response.json(call('delegate_tasks', { tasks }));
    if (!body.input.some((item) => item.type === 'function_call_output'))
      return Response.json(
        call('read_workspace', { section: 'organizations' }),
      );
    return Response.json(message('The saved organizations were checked.'));
  };
  const ctx = context(transport, {
    journal: appendStudioAgentJournal,
    claimChild: claimStudioAgentChild,
    claimChildStep: claimStudioAgentChildStep,
  });
  const parent = await runAsUser(owner, () => runStudioAgent(start, ctx));
  const childInput = (index) => ({
    kind: 'child_start',
    eventId,
    revision: 2,
    authorization: parent.delegations[index].authorization,
  });
  const child = await runAsUser(owner, () =>
    runStudioAgent(childInput(0), ctx),
  );
  await assert.rejects(
    runAsUser(owner, () => runStudioAgent(childInput(0), ctx)),
    /already ran/,
  );
  const resume = {
    kind: 'resume',
    eventId,
    revision: 2,
    continuation: child.continuation,
    operationId: child.command.operationId,
    result: { status: 'completed', summary: 'Read organizations.' },
  };
  await runAsUser(owner, () => runStudioAgent(resume, ctx));
  const paidBeforeReplay = paid;
  await assert.rejects(
    runAsUser(owner, () => runStudioAgent(resume, ctx)),
    /step already ran|conversation stopped/,
  );
  assert.equal(paid, paidBeforeReplay);
  const sibling = await runAsUser(owner, () =>
    runStudioAgent(childInput(1), ctx),
  );
  const siblingResume = {
    ...resume,
    continuation: sibling.continuation,
    operationId: sibling.command.operationId,
  };
  await assert.rejects(
    runAsUser(owner, () =>
      runStudioAgent(
        { ...siblingResume, revision: 3 },
        { ...ctx, event: { ...saved(), revision: 3 } },
      ),
    ),
    /source revision changed/,
  );
  await runAsUser(owner, () =>
    stopStudioAgentRun(eventId, messageId, parent.delegations[1].id),
  );
  const paidBeforeStop = paid;
  await assert.rejects(
    runAsUser(owner, () => runStudioAgent(siblingResume, ctx)),
    /conversation stopped/,
  );
  assert.equal(paid, paidBeforeStop);
  const runs = studioAgentRunsFromJournal(
    (await runAsUser(owner, () => readStudioAgentJournal(eventId))).entries,
  );
  assert.equal(runs[0].children[0].status, 'completed');
  assert.equal(runs[0].children[1].status, 'stopped');
});
