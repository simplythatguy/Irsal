import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/generation-job-transport.mjs';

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
        url.pathname.endsWith('/lib/server.ts') ||
        url.pathname.endsWith('/lib/auth.ts')
      )
        return {
          url: new URL(
            './fixtures/generation-job-transport.mjs',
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
const { enqueueGeneration, processGenerationJob } =
  await import('../lib/generation-jobs.ts');
const { blankCampaign } = await import('../lib/document.ts');
const { runAsUser } = await import('../lib/request-user.ts');
const user = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};

async function fixture(t) {
  const { pg, db } = await testDatabase();
  state.db = db;
  const queued = [];
  state.queue = {
    send: async (body) => {
      queued.push(body);
    },
  };
  const groupId = '33333333-3333-4333-a333-333333333333';
  const source = {
    ...blankCampaign('Chess night', groupId),
    id: '11111111-1111-4111-a111-111111111111',
    revision: 1,
    brief: 'University chess night',
    composerDraft: '',
    updatedAt: '2026-10-15T12:00:00.000Z',
  };
  await pg.query(
    "INSERT INTO campaign_groups(id,owner_id,name,updated_at) VALUES($1,'owner','Audit organization',$2)",
    [groupId, source.updatedAt],
  );
  await pg.query(
    "INSERT INTO campaigns(id,owner_id,name,payload,revision,updated_at,group_id) VALUES($1,'owner',$2,$3,1,$4,$5)",
    [source.id, source.name, JSON.stringify(source), source.updatedAt, groupId],
  );
  await pg.query(
    'INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES($1,$2,1,$3,$4)',
    ['source', source.id, JSON.stringify(source), source.updatedAt],
  );
  const input = {
    brief: source.brief,
    format: 'portrait',
    assets: [],
    comments: [],
    job: {
      requestId: crypto.randomUUID(),
      designId: source.id,
      sourceRevision: 1,
      inputCanvasId: 'main',
      targetCanvasId: 'main',
      kind: 'design',
    },
  };
  const query = db.transport.query,
    transaction = db.transport.transaction;
  t.after(async () => {
    db.transport.query = query;
    db.transport.transaction = transaction;
    state.db = null;
    state.queue = null;
    await pg.close();
  });
  const archive = () =>
    pg.query(
      "UPDATE campaigns SET payload=jsonb_set(payload,'{archived}','true'::jsonb),revision=revision+1 WHERE id=$1",
      [source.id],
    );
  function beforeInsert(mutate) {
    let changed = false;
    const apply = async (queries) => {
      if (
        !changed &&
        queries.some(({ text }) => text.includes('INSERT INTO generation_jobs'))
      ) {
        changed = true;
        await mutate();
      }
    };
    db.transport.query = async (request) => {
      await apply([request]);
      return query(request);
    };
    db.transport.transaction = async (requests) => {
      await apply(requests);
      return transaction(requests);
    };
  }
  return {
    pg,
    db,
    queued,
    source,
    input,
    archive,
    beforeInsert,
    enqueue: () =>
      runAsUser(user, () =>
        enqueueGeneration(input, 'https://fixture.invalid'),
      ),
  };
}

for (const change of [
  'archive-event',
  'archive-organization',
  'delete-event',
]) {
  test(`first generation acceptance rejects ${change} after preparation`, async (t) => {
    const f = await fixture(t);
    f.beforeInsert(() =>
      change === 'archive-event'
        ? f.archive()
        : change === 'archive-organization'
          ? f.pg.query('UPDATE campaign_groups SET archived=1 WHERE id=$1', [
              f.source.campaignId,
            ])
          : f.pg.query('DELETE FROM campaigns WHERE id=$1', [f.source.id]),
    );
    await assert.rejects(f.enqueue(), (error) => error.status === 409);
    assert.deepEqual(f.queued, []);
    assert.equal(
      (await f.pg.query('SELECT id FROM generation_jobs')).rows.length,
      0,
    );
  });
}

test('a newer active event revision does not replace the exact accepted source snapshot', async (t) => {
  const f = await fixture(t);
  f.beforeInsert(() =>
    f.pg.query(
      "UPDATE campaigns SET payload=jsonb_set(payload,'{composerDraft}','\"Later draft\"'::jsonb),revision=2 WHERE id=$1",
      [f.source.id],
    ),
  );
  const job = await f.enqueue();
  assert.equal(job.status, 'queued');
  const saved = (
    await f.pg.query('SELECT source_payload FROM generation_jobs WHERE id=$1', [
      job.id,
    ])
  ).rows[0].source_payload;
  assert.equal(saved.revision, 1);
  assert.equal(saved.composerDraft, '');
  assert.equal(f.queued.length, 1);
});

test('accepted and ambiguously queued requests replay after archive and execute once', async (t) => {
  const f = await fixture(t);
  let failQueue = true;
  state.queue = {
    send: async (body) => {
      if (failQueue) throw Error('Queue acknowledgement lost');
      f.queued.push(body);
    },
  };
  const first = await f.enqueue();
  await f.archive();
  failQueue = false;
  const replay = await f.enqueue();
  assert.equal(replay.id, first.id);
  assert.deepEqual(f.queued, [{ id: first.id }]);
  let executions = 0;
  const services = {
    db: f.db,
    execute: async () => {
      executions++;
      return Response.json({ message: 'Offline result' });
    },
  };
  await processGenerationJob(first.id, services);
  await processGenerationJob(first.id, services);
  assert.equal(executions, 1);
  assert.equal(
    (await f.pg.query('SELECT count(*)::int AS count FROM generation_jobs'))
      .rows[0].count,
    1,
  );
});
