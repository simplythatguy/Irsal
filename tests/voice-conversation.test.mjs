import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/event-workspace-transport.mjs';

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
          url: new URL(
            './fixtures/event-workspace-transport.mjs',
            import.meta.url,
          ).href,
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
const conversation = await import('../app/api/designs/[id]/messages/route.ts');
const { appendVoiceConversation, eventConversationKey } =
  await import('../lib/event-conversation-client.ts');
const { ReadCache } = await import('../lib/read-cache.ts');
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
const eventId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const orgId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const context = (id = eventId) => ({ params: Promise.resolve({ id }) });
const message = (id = 'voice-user', patch = {}) => ({
  id,
  role: 'user',
  text: 'How are the background tasks progressing?',
  source: 'voice',
  createdAt: '2026-10-12T12:00:00Z',
  ...patch,
});
const request = (body, id = eventId) =>
  new Request('https://studio.example/api/designs/' + id + '/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const post = (messages, id = eventId, user = owner) =>
  runAsUser(user, () =>
    conversation.POST(request({ messages }, id), context(id)),
  );
async function json(response, status = 200) {
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}
async function setup(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.files.clear();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('Provider access is forbidden.');
  };
  t.after(async () => {
    globalThis.fetch = originalFetch;
    state.db = null;
    state.files.clear();
    await pg.close();
  });
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES ($1,'owner','Organization','2026-10-12')",
    [orgId],
  );
  const campaign = {
    ...blankCampaign('Event', orgId),
    id: eventId,
    revision: 7,
  };
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,group_id,payload,revision,updated_at) VALUES ($1,'owner','Event',$2,$3,7,'2026-10-12')",
    [eventId, orgId, JSON.stringify(campaign)],
  );
  return { pg, db, campaign };
}
const count = async (pg) =>
  (
    await pg.query(
      'SELECT count(*)::integer AS n FROM event_conversation_messages',
    )
  ).rows[0].n;
async function asset(pg, assetOwner = 'owner', ready = true) {
  const id = crypto.randomUUID();
  await pg.query(
    'INSERT INTO stored_assets(key,owner_id,state) VALUES ($1,$2,$3)',
    [id, assetOwner, ready ? 'ready' : 'uploading'],
  );
  state.files.set(id, { customMetadata: { ownerId: assetOwner } });
  return { url: '/api/assets/' + id, name: 'Reference.png' };
}

test('foreground turns are immediately readable while the native campaign payload and revision stay unchanged', async (t) => {
  const { pg, campaign } = await setup(t);
  const input = [
    message(),
    message('voice-answer', {
      role: 'assistant',
      text: 'The research task is still running.',
    }),
  ];
  const result = await json(await post(input));
  assert.equal(result.eventId, eventId);
  assert.equal(result.revision, 7);
  assert.deepEqual(
    result.messages.map(({ position: _position, ...saved }) => saved),
    input,
  );
  assert.ok(
    BigInt(result.messages[0].position) < BigInt(result.messages[1].position),
  );
  const row = (
    await pg.query(
      'SELECT payload,revision,updated_at FROM campaigns WHERE id=$1',
      [eventId],
    )
  ).rows[0];
  assert.deepEqual(row.payload, campaign);
  assert.equal(row.revision, 7);
  assert.equal(row.updated_at, '2026-10-12');
  assert.equal(
    (await pg.query('SELECT count(*)::integer AS n FROM revisions')).rows[0].n,
    0,
  );
  const read = await json(
    await runAsUser(owner, () =>
      conversation.GET(
        new Request(
          'https://studio.example/api/designs/' + eventId + '/messages',
        ),
        context(),
      ),
    ),
  );
  assert.deepEqual(read.messages, result.messages);
});

test('exact replay keeps immutable positions, native mirrored sources are benign, and a mismatched ID rejects the whole batch', async (t) => {
  const { pg } = await setup(t);
  const original = message();
  await pg.query(
    "INSERT INTO event_conversation_messages(event_id,owner_id,message_id,message) VALUES ($1,'owner',$2,$3)",
    [eventId, original.id, JSON.stringify(original)],
  );
  const first = await json(await post([original]));
  assert.deepEqual(await json(await post([original])), first);
  assert.equal(await count(pg), 1);
  await json(
    await post([
      message('must-not-be-saved'),
      { ...original, text: 'Replace the first turn.' },
    ]),
    409,
  );
  assert.equal(await count(pg), 1);
  assert.equal(
    (await pg.query('SELECT message FROM event_conversation_messages')).rows[0]
      .message.text,
    original.text,
  );
});

test('authentication and exact event ownership are required even for replay', async (t) => {
  const { pg } = await setup(t);
  assert.equal(
    (await conversation.POST(request({ messages: [message()] }), context()))
      .status,
    401,
  );
  await json(await post([message()], eventId, foreign), 404);
  await json(await post([message()], crypto.randomUUID()), 404);
  await json(await post([message()]));
  await json(await post([message()], eventId, foreign), 404);
  assert.equal(await count(pg), 1);
});

test('attachments require registered ready assets and matching private R2 ownership', async (t) => {
  const { pg } = await setup(t);
  const own = await asset(pg);
  const other = await asset(pg, 'team');
  const missing = {
    url: '/api/assets/' + crypto.randomUUID(),
    name: 'Missing.png',
  };
  const ownWrongR2 = await asset(pg);
  state.files.set(ownWrongR2.url.slice('/api/assets/'.length), {
    customMetadata: { ownerId: 'team' },
  });
  const imageOnly = message('image-only', { text: '', attachments: [own] });
  const saved = await json(await post([imageOnly]));
  assert.deepEqual(saved.messages[0].attachments, [own]);
  for (const attachment of [other, missing, ownWrongR2])
    await json(
      await post([message(crypto.randomUUID(), { attachments: [attachment] })]),
      404,
    );
  await json(
    await post([
      message('invalid-asset', {
        attachments: [{ url: '/api/assets/arbitrary', name: 'Wrong' }],
      }),
    ]),
    400,
  );
  assert.equal(await count(pg), 1);
});

test('archived events, archived organizations and deleted events cannot append or replay', async (t) => {
  const { pg, campaign } = await setup(t);
  const turn = message();
  await json(await post([turn]));
  await pg.query(
    "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true'::jsonb) WHERE id=$1",
    [eventId],
  );
  await json(await post([turn]), 404);
  await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
    JSON.stringify(campaign),
    eventId,
  ]);
  await pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [orgId]);
  await json(await post([turn]), 404);
  await pg.query('UPDATE campaign_groups SET archived=0 WHERE id=$1', [orgId]);
  await pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
  await json(await post([turn]), 404);
  assert.equal(await count(pg), 0);
});

test('archive or deletion during asset validation is rechecked before any journal insert', async (t) => {
  const { pg, campaign } = await setup(t);
  const own = await asset(pg);
  const metadata = state.files.get(own.url.slice('/api/assets/'.length));
  for (const action of ['archive', 'delete']) {
    const originalGet = state.files.get.bind(state.files);
    let observed;
    const waiting = new Promise((resolve) => {
      observed = resolve;
    });
    let release;
    const head = new Promise((resolve) => {
      release = resolve;
    });
    state.files.get = () => {
      observed();
      return head;
    };
    const pending = post([message('racing-' + action, { attachments: [own] })]);
    await waiting;
    if (action === 'archive')
      await pg.query(
        "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true'::jsonb) WHERE id=$1",
        [eventId],
      );
    else await pg.query('DELETE FROM campaigns WHERE id=$1', [eventId]);
    release(metadata);
    await json(await pending, 404);
    state.files.get = originalGet;
    assert.equal(await count(pg), 0);
    if (action === 'archive')
      await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
        JSON.stringify(campaign),
        eventId,
      ]);
  }
});

test('strict bounded voice messages reject tool authority, duplicate IDs, empty messages and partial batches', async (t) => {
  const { pg } = await setup(t);
  for (const input of [
    [message('one', { source: 'text' })],
    [message('one', { role: 'tool' })],
    [message('one', { grant: 'invented' })],
    [message('one', { canvasIds: ['main'] })],
    [message('one', { text: '   ' })],
    [message('one', { text: 'x'.repeat(10001) })],
    [message(), message()],
    Array.from({ length: 9 }, (_, index) => message('turn-' + index)),
    [message('good'), message('bad', { operationId: crypto.randomUUID() })],
    [],
  ])
    await json(await post(input), 400);
  const response = await runAsUser(owner, () =>
    conversation.POST(
      request({ messages: [message()], confirmed: true }),
      context(),
    ),
  );
  await json(response, 400);
  assert.equal(await count(pg), 0);
});

test('the browser helper returns saved positions and invalidates only this event conversation after success', async (t) => {
  await setup(t);
  const cache = new ReadCache();
  const key = eventConversationKey(eventId, 7);
  const unrelated = eventConversationKey(crypto.randomUUID(), 7);
  cache.remember(key, { old: true });
  cache.remember(unrelated, { retained: true });
  globalThis.fetch = async (url, init) => {
    if (typeof url !== 'string') throw new Error('Unexpected browser request.');
    return runAsUser(owner, () =>
      conversation.POST(
        new Request('https://studio.example' + url, init),
        context(),
      ),
    );
  };
  const input = [message()];
  const saved = await appendVoiceConversation(cache, eventId, input);
  assert.equal(saved.revision, 7);
  assert.equal(saved.messages[0].text, input[0].text);
  assert.match(saved.messages[0].position, /^[1-9][0-9]*$/);
  assert.equal(cache.peek(key), undefined);
  assert.deepEqual(cache.peek(unrelated), { retained: true });
  cache.remember(key, { known: true });
  await assert.rejects(
    appendVoiceConversation(cache, eventId, [{ ...input[0], text: 'Changed' }]),
    { status: 409 },
  );
  assert.deepEqual(cache.peek(key), { known: true });
});

test('the journal append works with SELECT/INSERT privileges and never needs journal UPDATE or DELETE', async (t) => {
  const { pg } = await setup(t);
  await pg.exec(`CREATE ROLE voice_journal_runtime;
    GRANT SELECT ON campaigns,campaign_groups,stored_assets,studio_users TO voice_journal_runtime;
    GRANT UPDATE ON campaigns,campaign_groups,studio_users TO voice_journal_runtime;
    GRANT SELECT,INSERT ON event_conversation_messages TO voice_journal_runtime;
    GRANT USAGE ON SEQUENCE event_conversation_messages_position_seq TO voice_journal_runtime;
    SET ROLE voice_journal_runtime;`);
  try {
    await json(await post([message()]));
    await json(await post([message()]));
    await assert.rejects(
      pg.query(
        "UPDATE event_conversation_messages SET message=jsonb_set(message,'{text}','\"Changed\"'::jsonb)",
      ),
      { code: '42501' },
    );
    await assert.rejects(pg.query('DELETE FROM event_conversation_messages'), {
      code: '42501',
    });
    assert.equal(
      (await pg.query('SELECT revision FROM campaigns WHERE id=$1', [eventId]))
        .rows[0].revision,
      7,
    );
    assert.equal(await count(pg), 1);
  } finally {
    await pg.exec('RESET ROLE');
  }
});
