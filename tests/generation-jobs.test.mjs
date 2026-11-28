import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testDatabase } from './fixtures/postgres.mjs';
import { state } from './fixtures/generation-job-transport.mjs';
import { loadModule } from './fixtures/studio-generation-harness.mjs';

registerHooks({
  resolve(specifier, context, next) {
    const normalized = specifier.startsWith('@/')
      ? new URL('../' + specifier.slice(2), import.meta.url)
      : specifier.startsWith('.')
        ? new URL(specifier, context.parentURL)
        : null;
    if (normalized) {
      if (!extname(normalized.pathname)) normalized.pathname += '.ts';
      if (
        normalized.pathname.endsWith('/lib/server.ts') ||
        normalized.pathname.endsWith('/lib/auth.ts')
      )
        return {
          url: new URL(
            './fixtures/generation-job-transport.mjs',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
      if (existsSync(fileURLToPath(normalized)))
        return { url: normalized.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const {
  consumeGenerationJob,
  claimGenerationJob,
  enqueueGeneration,
  listGenerationJobs,
  processGenerationJob,
  readGenerationJob,
} = await import('../lib/generation-jobs.ts');
const { blankCampaign } = await import('../lib/document.ts');
const { canvasesFor, addCanvas, selectCanvas } = await import('../lib/canvases.ts');
const { imageDocument } = await import('../lib/image-design.ts');
const { posterGenerationRequestSchema } = await import('../lib/poster-generation.ts');
const { generationJobCanvas, waitForGenerationJob } =
  await import('../lib/generation-job-client.ts');
const { runAsUser, requestUser } = await import('../lib/request-user.ts');
const { POST: createDesign } = await import('../app/api/designs/route.ts');

const user = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};

test('recovery restores the first poster canvas from its accepted job', () => {
  const source = { ...blankCampaign(), canvasFormat: 'custom' };
  source.document.customSize = { width: 1200, height: 1600 };
  const original = structuredClone(source);
  const canvas = generationJobCanvas({
    source,
    operation: { kind: 'design', targetCanvasId: 'main' },
  });
  assert.equal(canvas.id, 'main');
  assert.equal(canvas.format, 'custom');
  assert.deepEqual(canvas.document.customSize, source.document.customSize);
  assert.deepEqual(canvas.document.layers, []);
  assert.deepEqual(source, original);
});

test('recovery restores the accepted edit canvas without replacing its source', () => {
  const source = blankCampaign();
  source.document.layers = [{ id: 'original', type: 'image' }];
  const original = structuredClone(source);
  const canvas = generationJobCanvas({
    source,
    operation: {
      kind: 'design',
      targetCanvasId: 'main',
      resultCanvasId: 'accepted-result',
    },
  });
  assert.equal(canvas.id, 'accepted-result');
  assert.deepEqual(canvas.document.layers, []);
  assert.deepEqual(source, original);
  assert.equal(canvasesFor(source).length, 1);
});

test('recovery keeps format target identity, source link and custom dimensions', () => {
  const source = addCanvas(blankCampaign(), 'main', 'custom', false, 'format');
  source.document.customSize = { width: 1080, height: 1920 };
  source.canvases[1].sourceCanvasId = 'main';
  const canvas = generationJobCanvas({
    source,
    operation: {
      kind: 'format',
      inputCanvasId: 'main',
      targetCanvasId: 'format',
    },
  });
  assert.equal(canvas.id, 'format');
  assert.equal(canvas.sourceCanvasId, 'main');
  assert.equal(canvas.format, 'custom');
  assert.deepEqual(canvas.document.customSize, { width: 1080, height: 1920 });
  assert.equal(
    generationJobCanvas({ source, operation: { targetCanvasId: 'missing' } }),
    null,
  );
});

test(
  'polling exposes a running job before completion without resubmitting it',
  { timeout: 5000 },
  async (t) => {
    const running = {
      id: 'accepted-job',
      status: 'running',
      progress: 'Creating your design…',
      source: blankCampaign(),
      operation: { kind: 'design', targetCanvasId: 'main' },
    };
    const completed = { ...running, status: 'succeeded', progress: 'Ready' };
    const requests = [];
    const updates = [];
    const progress = [];
    let notify;
    const observed = new Promise((resolve) => {
      notify = resolve;
    });
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      requests.push({ url, method: init?.method ?? 'GET' });
      return Response.json(requests.length === 1 ? running : completed);
    });
    let finished = false;
    const pending = waitForGenerationJob(
      running.id,
      (value) => progress.push(value),
      (job) => {
        updates.push(job);
        notify();
      },
    ).then((job) => {
      finished = true;
      return job;
    });
    await observed;
    assert.equal(finished, false);
    assert.equal(updates[0].status, 'running');
    assert.equal(generationJobCanvas(updates[0]).id, 'main');
    assert.deepEqual(await pending, completed);
    assert.deepEqual(
      updates.map((job) => job.status),
      ['running', 'succeeded'],
    );
    assert.deepEqual(progress, ['Creating your design…', 'Ready']);
    assert.deepEqual(requests, [
      { url: '/api/generate/accepted-job', method: 'GET' },
      { url: '/api/generate/accepted-job?view=progress', method: 'GET' },
    ]);
  },
);

test('a prolonged status outage stops the visible generation wait without resubmitting', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const requests = [];
  const progress = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url, method: init?.method ?? 'GET', signal: init?.signal });
    now += 30000;
    return Response.json({ error: 'Temporary server error' }, { status: 503 });
  });
  const pending = waitForGenerationJob('saved-job', (value) =>
    progress.push(value),
  );
  for (let i = 0; i < 2; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(1500);
  }
  await assert.rejects(pending, /cannot confirm this poster’s status/);
  assert.equal(requests.length, 3);
  assert.ok(requests.every((request) => request.method === 'GET'));
  assert.ok(requests.every((request) => request.signal instanceof AbortSignal));
  assert.deepEqual(progress, [
    'Connection lost — checking your saved poster request…',
    'Connection lost — checking your saved poster request…',
  ]);
});

test('progress reads omit saved content, enforce ownership and retain terminal recovery', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.queue = { async send() {} };
  try {
    const design = await savedDesign(pg);
    const job = await runAsUser(user, () =>
      enqueueGeneration(requestFor(design), 'https://irsal.ai'),
    );
    const full = await runAsUser(user, () => readGenerationJob(job.id));
    const compact = await runAsUser(user, () =>
      readGenerationJob(job.id, true),
    );
    assert.equal(full.source.id, design.id);
    assert.deepEqual(Object.keys(compact).sort(), [
      'createdAt',
      'designId',
      'id',
      'progress',
      'status',
    ]);
    assert.ok(JSON.stringify(compact).length < JSON.stringify(full).length / 3);

    await pg.query(
      "UPDATE generation_jobs SET status='running',lease_until=now()-interval '1 second' WHERE id=$1",
      [job.id],
    );
    await assert.rejects(
      runAsUser(
        { id: 'team', email: 'team@example.test', workosId: 'workos_team' },
        () => readGenerationJob(job.id, true),
      ),
      /not found/,
    );
    assert.equal(
      (
        await pg.query('SELECT status FROM generation_jobs WHERE id=$1', [
          job.id,
        ])
      ).rows[0].status,
      'running',
    );
    const terminal = await runAsUser(user, () =>
      readGenerationJob(job.id, true),
    );
    assert.equal(terminal.status, 'failed');
    assert.equal(terminal.failure.failedStage, 'interrupted');
    assert.deepEqual(terminal.source, full.source);
    assert.deepEqual(terminal.operation, full.operation);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('compact polling restores the source once and still returns the complete result', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const detail = {
    id: 'compact',
    designId: 'design',
    status: 'running',
    progress: 'Creating',
    source: blankCampaign(),
    operation: { kind: 'design', targetCanvasId: 'main' },
  };
  const terminal = {
    ...detail,
    status: 'succeeded',
    progress: 'Ready',
    result: { message: 'Done' },
  };
  const responses = [
    detail,
    {
      id: detail.id,
      designId: detail.designId,
      status: 'running',
      progress: 'Still creating',
    },
    terminal,
  ];
  const updates = [],
    progress = [],
    urls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(url);
    return Response.json(responses.shift());
  });
  const pending = waitForGenerationJob(
    'compact',
    (value) => progress.push(value),
    (value) => updates.push(value),
  );
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(1500);
  }
  assert.deepEqual(await pending, terminal);
  assert.deepEqual(updates, [detail, terminal]);
  assert.deepEqual(progress, ['Creating', 'Still creating', 'Ready']);
  assert.deepEqual(urls, [
    '/api/generate/compact',
    '/api/generate/compact?view=progress',
    '/api/generate/compact?view=progress',
  ]);
});

test('design creation requires an active campaign owned by the current user', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  const active = '33333333-3333-4333-a333-333333333333';
  const archived = '44444444-4444-4444-a444-444444444444';
  const foreign = '55555555-5555-4555-a555-555555555555';
  try {
    await pg.query(
      `INSERT INTO campaign_groups(id,owner_id,name,archived,updated_at) VALUES
      ($1,'owner','Active',0,'2026-09-16'),
      ($2,'owner','Archived',1,'2026-09-16'),
      ($3,'team','Private',0,'2026-09-16')`,
      [active, archived, foreign],
    );
    for (const campaignId of [
      undefined,
      null,
      archived,
      foreign,
      crypto.randomUUID(),
      active,
    ]) {
      const response = await runAsUser(user, () =>
        createDesign(
          new Request('https://staging.irsal.ai/api/designs', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              ...blankCampaign(),
              campaignId,
              composerDraft: 'A community gathering',
            }),
          }),
        ),
      );
      assert.equal(response.status, campaignId === active ? 201 : 400);
      if (campaignId !== active) {
        assert.match((await response.json()).error, /Choose an active project/);
        assert.equal(
          (await pg.query('SELECT id FROM campaigns')).rows.length,
          0,
        );
      } else {
        assert.equal((await response.json()).campaignId, active);
        assert.equal(
          (await pg.query('SELECT id FROM campaigns')).rows.length,
          1,
        );
        assert.equal(
          (await pg.query('SELECT id FROM revisions')).rows.length,
          1,
        );
      }
    }
  } finally {
    state.db = null;
    await pg.close();
  }
});

async function savedDesign(
  pg,
  campaignId = '33333333-3333-4333-a333-333333333333',
) {
  if (campaignId)
    await pg.query(
      `INSERT INTO campaign_groups(id,owner_id,name,updated_at)
       VALUES($1,'owner','Queued campaign',$2)`,
      [campaignId, '2026-09-14T20:00:00.000Z'],
    );
  const design = {
    ...blankCampaign(),
    id: '11111111-1111-4111-a111-111111111111',
    campaignId,
    name: 'Queued poster',
    brief: 'A neighborhood book night',
    revision: 1,
    updatedAt: '2026-09-14T20:00:00.000Z',
    messages: [
      {
        id: '22222222-2222-4222-a222-222222222222',
        role: 'user',
        text: 'A neighborhood book night',
      },
    ],
    generation: {
      pipeline: 'image-chat-v1',
      timings: {},
      recovery: {
        kind: 'concept',
        brief: 'A neighborhood book night',
        feedback: 'Generation was interrupted. Send again to retry.',
        reviewed: [],
        reflow: false,
      },
    },
  };
  const payload = JSON.stringify(design);
  await pg.query(
    `INSERT INTO campaigns(id,owner_id,name,payload,revision,updated_at,group_id)
     VALUES($1,'owner',$2,$3,1,$4,$5)`,
    [design.id, design.name, payload, design.updatedAt, campaignId],
  );
  await pg.query(
    `INSERT INTO revisions(id,campaign_id,revision,payload,created_at)
     VALUES($1,$2,1,$3,$4)`,
    ['revision-1', design.id, payload, design.updatedAt],
  );
  return design;
}

function requestFor(design, requestId = crypto.randomUUID()) {
  return {
    brief: design.brief,
    format: 'portrait',
    assets: [],
    comments: [],
    job: {
      requestId,
      designId: design.id,
      sourceRevision: design.revision,
      inputCanvasId: 'main',
      targetCanvasId: 'main',
      kind: 'design',
    },
  };
}

function secondPoster(design) {
  const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const document = imageDocument(
    '/api/assets/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'portrait',
  );
  return {
    ...selectCanvas({
      ...design,
      canvases: [...canvasesFor(design), {
        id, name: 'Design 2', format: 'portrait', document,
      }],
    }, id),
    messages: [...design.messages, {
      id: 'poster-ready', role: 'assistant', text: 'Your changes are ready.',
      canvasIds: [id],
    }],
  };
}

test('editing a completed second poster submits valid existing poster references', async () => {
  const document = await import('../lib/document.ts');
  const canvases = await import('../lib/canvases.ts');
  const workspace = await import('../lib/canvas-workspace.ts');
  const event = secondPoster({
    ...blankCampaign(),
    id: crypto.randomUUID(), revision: 1, messages: [],
  });
  const requests = [];
  const result = { event: event.event, document: event.document, message: 'Ready', reflow: false };
  const pipeline = loadModule('lib/design-pipeline.ts', {
    './document': document, './canvases': canvases,
    './canvas-workspace': workspace,
    './export': {},
    './image-context': { prepareImageContext: async () => ({}) },
    './generation-job-client': {
      async submitGeneration(input) {
        requests.push(posterGenerationRequestSchema.parse(input));
        return result;
      },
    },
  });
  const completed = await pipeline.generateDesign(event,
    'like a much lighter red, almost white', false, () => {},
    undefined, undefined, { resultCanvasId: crypto.randomUUID() });
  assert.equal(completed.document, event.document);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].current.activeCanvasId, event.activeCanvasId);
  assert.deepEqual(requests[0].current.messages.at(-1).canvasIds, [event.activeCanvasId]);
  assert.equal(requests[0].current.document.layers[0].src, event.document.layers[0].src);
});

test('queued edits normalize a completed second poster without invalidating saved conversation references', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.queue = { async send() {} };
  try {
    const design = secondPoster(await savedDesign(pg));
    const payload = JSON.stringify(design);
    await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [payload, design.id]);
    await pg.query('UPDATE revisions SET payload=$1 WHERE campaign_id=$2 AND revision=1', [payload, design.id]);
    const input = requestFor(design);
    input.current = design;
    input.sourceUrl = design.document.layers[0].src;
    input.job.inputCanvasId = design.activeCanvasId;
    input.job.targetCanvasId = design.activeCanvasId;
    input.job.resultCanvasId = crypto.randomUUID();
    const receipt = await runAsUser(user, () => enqueueGeneration(input, 'https://irsal.test'));
    const job = await runAsUser(user, () => readGenerationJob(receipt.id));
    assert.equal(job.status, 'queued');
    assert.equal(job.operation.inputCanvasId, design.activeCanvasId);
    assert.equal(job.source.document.layers[0].src, design.document.layers[0].src);
    assert.deepEqual(job.source.messages.at(-1).canvasIds, [design.activeCanvasId]);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('assistant jobs bind ordered references to the exact owned saved user message and replay the same identity', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  const queuedMessages = [];
  state.queue = {
    async send(body) {
      queuedMessages.push(body);
    },
  };
  try {
    const design = await savedDesign(pg);
    const first = {
      url: '/api/assets/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'First upload',
    };
    const second = {
      url: '/api/assets/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      name: 'Second upload',
    };
    const later = {
      url: '/api/assets/cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      name: 'Next turn',
    };
    design.attachments = [first, second, later];
    design.messages[0].attachments = [second, first];
    design.messages.push({
      id: 'other-user',
      role: 'user',
      text: 'No references on this turn',
    });
    const payload = JSON.stringify(design);
    await pg.query(
      'UPDATE revisions SET payload=$1 WHERE campaign_id=$2 AND revision=1',
      [payload, design.id],
    );
    // A later saved Event must not change the historical message/references.
    await pg.query('UPDATE campaigns SET payload=$1,revision=2 WHERE id=$2', [
      JSON.stringify({ ...design, revision: 2, messages: [] }),
      design.id,
    ]);
    const input = requestFor(design);
    input.job.userMessageId = design.messages[0].id;
    input.assets = [
      later.url,
      '/api/assets/dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    ];
    const firstJob = await runAsUser(user, () =>
      enqueueGeneration(input, 'https://irsal.test'),
    );
    const replay = await runAsUser(user, () =>
      enqueueGeneration(
        {
          ...input,
          job: Object.fromEntries(Object.entries(input.job).reverse()),
        },
        'https://irsal.test',
      ),
    );
    assert.equal(replay.id, firstJob.id);
    assert.equal(queuedMessages.length, 1);
    const detail = await runAsUser(user, () => readGenerationJob(firstJob.id));
    assert.equal(detail.operation.userMessageId, design.messages[0].id);
    assert.deepEqual(detail.assets, [second.url, first.url]);
    assert.deepEqual(
      detail.source.attachments,
      design.attachments,
      'the exact source revision is retained',
    );
    assert.equal(detail.source.revision, 1);
    for (const userMessageId of ['other-user', undefined])
      await assert.rejects(
        runAsUser(user, () =>
          enqueueGeneration(
            { ...input, job: { ...input.job, userMessageId } },
            'https://irsal.test',
          ),
        ),
        (error) => error.status === 409,
      );
    await assert.rejects(
      runAsUser(user, () =>
        enqueueGeneration(
          { ...input, job: { ...input.job, sourceRevision: 2 } },
          'https://irsal.test',
        ),
      ),
      (error) => error.status === 409,
    );
    let paidRequests = 0;
    const services = {
      db,
      async execute(request) {
        paidRequests++;
        assert.deepEqual(request.assets, [second.url, first.url]);
        return Response.json({
          event: design.event,
          document: design.document,
          message: 'Fixture',
          reflow: false,
        });
      },
    };
    await processGenerationJob(firstJob.id, services);
    await processGenerationJob(firstJob.id, services);
    assert.equal(
      paidRequests,
      1,
      'duplicate receipts cannot start another paid request',
    );
    assert.equal(queuedMessages.length, 1);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('accepted first-poster jobs freeze earlier conversation at the exact saved source and replay one generation', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  const queued = [];
  state.queue = {
    async send(message) {
      queued.push(message);
    },
  };
  try {
    const design = await savedDesign(pg);
    design.messages = [
      {
        id: 'initial',
        role: 'user',
        text: 'Print "NIGHT MARKET" exactly. Friday, 23 October. Use blue.',
      },
      {
        id: 'proposal',
        role: 'assistant',
        text: 'I suggest a gold "Moonlight Shopping" headline.',
      },
      {
        id: 'correction',
        role: 'user',
        text: 'Keep NIGHT MARKET. Change blue to deep red. No sponsors.',
      },
      { id: 'generate', role: 'user', text: 'Generate it now.' },
      { id: 'later', role: 'user', text: 'FUTURE REQUEST' },
    ];
    await pg.query(
      'UPDATE revisions SET payload=$1 WHERE campaign_id=$2 AND revision=1',
      [JSON.stringify(design), design.id],
    );
    const input = requestFor(design);
    input.brief = 'Generate it now.';
    input.job.userMessageId = 'generate';
    input.conversation = {
      messages: [{ role: 'user', text: 'FORGED CLIENT FACT' }],
      omittedMessages: 0,
    };
    const accepted = await runAsUser(user, () =>
      enqueueGeneration(input, 'https://irsal.test'),
    );
    const replay = await runAsUser(user, () =>
      enqueueGeneration(input, 'https://irsal.test'),
    );
    assert.equal(accepted.id, replay.id);
    assert.equal(queued.length, 1);
    // Mutating current saved state cannot rewrite accepted context.
    await pg.query('UPDATE campaigns SET payload=$1,revision=2 WHERE id=$2', [
      JSON.stringify({ ...design, revision: 2, messages: [] }),
      design.id,
    ]);
    let executions = 0;
    const services = {
      db,
      async execute(request) {
        executions++;
        assert.equal(request.current, undefined);
        assert.equal(request.brief, input.brief);
        assert.deepEqual(request.conversation, {
          messages: design.messages
            .slice(0, 3)
            .map(({ role, text }) => ({ role, text })),
          omittedMessages: 0,
        });
        return Response.json({
          event: design.event,
          document: design.document,
          message: 'Fixture',
          reflow: false,
        });
      },
    };
    await processGenerationJob(accepted.id, services);
    await processGenerationJob(accepted.id, services);
    assert.equal(executions, 1);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('message attachment binding rejects missing, assistant and foreign identities, with legacy native compatibility', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  const queued = [];
  state.queue = {
    async send(body) {
      queued.push(body);
    },
  };
  try {
    const design = await savedDesign(pg);
    const asset = {
      url: '/api/assets/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Queued native reference',
    };
    design.attachments = [asset];
    design.messages.push({
      id: 'assistant-message',
      role: 'assistant',
      text: 'A reply',
      attachments: [asset],
    });
    const payload = JSON.stringify(design);
    await pg.query(
      'UPDATE revisions SET payload=$1 WHERE campaign_id=$2 AND revision=1',
      [payload, design.id],
    );
    await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
      payload,
      design.id,
    ]);
    for (const id of [
      'missing-message',
      'assistant-message',
      'foreign-user-message',
    ]) {
      const input = requestFor(design);
      input.job.userMessageId = id;
      await assert.rejects(
        runAsUser(user, () => enqueueGeneration(input, 'https://irsal.test')),
        (error) => error.status === 409,
      );
    }
    const team = {
      id: 'team',
      email: 'team@example.test',
      workosId: 'workos_team',
    };
    const foreign = requestFor(design);
    foreign.job.userMessageId = design.messages[0].id;
    await assert.rejects(
      runAsUser(team, () => enqueueGeneration(foreign, 'https://irsal.test')),
      (error) => error.status === 409,
    );
    assert.equal(queued.length, 0);
    const empty = requestFor(design);
    empty.job.userMessageId = design.messages[0].id;
    empty.assets = [asset.url];
    const emptyJob = await runAsUser(user, () =>
      enqueueGeneration(empty, 'https://irsal.test'),
    );
    assert.deepEqual(
      (await runAsUser(user, () => readGenerationJob(emptyJob.id))).assets,
      [],
    );
    const legacyJob = await runAsUser(user, () =>
      enqueueGeneration(requestFor(design), 'https://irsal.test'),
    );
    assert.deepEqual(
      (await runAsUser(user, () => readGenerationJob(legacyJob.id))).assets,
      [asset.url],
    );
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('an unassigned saved design cannot queue a poster by supplying another campaign in the request', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  let sent = 0;
  state.queue = {
    async send() {
      sent++;
    },
  };
  try {
    const design = await savedDesign(pg, null);
    await runAsUser(user, () =>
      assert.rejects(
        enqueueGeneration(
          {
            ...requestFor(design),
            campaignId: '33333333-3333-4333-a333-333333333333',
          },
          'https://staging.irsal.ai',
        ),
        /Choose an active project/,
      ),
    );
    assert.equal(sent, 0);
    assert.equal(
      (await pg.query('SELECT id FROM generation_jobs')).rows.length,
      0,
    );
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('accepted brand context is server-owned, frozen, and uses saved rather than spoofed choices', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.queue = { send: async () => {} };
  try {
    const design = await savedDesign(pg);
    design.brandSelection = {
      colors: false,
      icon: true,
      logo: true,
      logoVariantUrl: '/api/assets/bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb',
      logoTreatment: 'white',
      sponsorLogos: false,
    };
    await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
      JSON.stringify(design),
      design.id,
    ]);
    await pg.query(
      'UPDATE revisions SET payload=$1 WHERE campaign_id=$2 AND revision=1',
      [JSON.stringify(design), design.id],
    );
    await pg.query(
      "UPDATE campaign_groups SET brand_brief='Original direction',brand_kit=$1,revision=2 WHERE id=$2",
      [
        JSON.stringify({
          primaryColor: '#005A36',
          secondaryColors: ['#FFFFFF'],
          icon: {
            url: '/api/assets/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
            name: 'Company icon',
          },
          logoVariants: [
            {
              url: '/api/assets/bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb',
              name: 'White wordmark',
              usage: 'Dark backgrounds',
              tone: 'light',
            },
            {
              url: '/api/assets/cccccccc-cccc-4ccc-bccc-cccccccccccc',
              name: 'Black wordmark',
              usage: 'Light backgrounds',
              tone: 'dark',
            },
          ],
        }),
        design.campaignId,
      ],
    );
    const input = {
      ...requestFor(design),
      brandSelection: {
        colors: true,
        icon: false,
        logo: false,
        sponsorLogos: true,
      },
      campaignContext: { name: 'Spoofed' },
    };
    const queued = await runAsUser(user, () =>
      enqueueGeneration(input, 'https://staging.irsal.ai'),
    );
    await pg.query(
      "UPDATE campaign_groups SET brand_brief='New unrelated direction',brand_kit='{}',revision=3 WHERE id=$1",
      [design.campaignId],
    );
    let executions = 0;
    await processGenerationJob(queued.id, {
      db,
      async execute(_value, _origin, _progress, context) {
        executions++;
        assert.equal(context.name, 'Queued campaign');
        assert.equal(context.brandBrief, 'Original direction');
        assert.equal(context.revision, 2);
        assert.equal(context.brandKit.primaryColor, '#005A36');
        assert.deepEqual(context.brandKit.icon, {
          url: '/api/assets/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
          name: 'Company icon',
        });
        assert.equal(context.brandKit.logoVariants.length, 2);
        assert.deepEqual(context.selection, design.brandSelection);
        return Response.json({
          event: design.event,
          document: design.document,
          message: 'Fixture',
          reflow: false,
        });
      },
    });
    assert.equal(executions, 1);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('event branding overrides are taken from the saved revision and frozen before the worker runs', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.queue = { async send() {} };
  try {
    const design = await savedDesign(pg);
    design.organizationOverrides = {
      brandBrief: 'An exact event direction',
      brandKit: { primaryColor: '#123456' },
    };
    await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
      JSON.stringify(design),
      design.id,
    ]);
    await pg.query(
      'UPDATE revisions SET payload=$1 WHERE campaign_id=$2 AND revision=1',
      [JSON.stringify(design), design.id],
    );
    const queued = await runAsUser(user, () =>
      enqueueGeneration(requestFor(design), 'https://irsal.ai'),
    );
    await pg.query(
      "UPDATE campaign_groups SET brand_brief='Later organization direction',brand_kit='{}' WHERE id=$1",
      [design.campaignId],
    );
    await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
      JSON.stringify({
        ...design,
        organizationOverrides: { brandBrief: 'Later event direction' },
      }),
      design.id,
    ]);
    let executions = 0;
    await processGenerationJob(queued.id, {
      db,
      async execute(_value, _origin, _progress, context) {
        executions++;
        assert.equal(context.brandBrief, 'An exact event direction');
        assert.equal(context.brandKit.primaryColor, '#123456');
        return Response.json({
          event: design.event,
          document: design.document,
          message: 'Fixture',
          reflow: false,
        });
      },
    });
    assert.equal(executions, 1);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('format acceptance pins the saved source image and excludes unsent content while retaining the draft', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  state.queue = { async send() {} };
  try {
    const saved = await savedDesign(pg);
    const image = '/api/assets/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
    const attachment = '/api/assets/bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
    const target = crypto.randomUUID();
    const design = addCanvas(
      {
        ...saved,
        document: imageDocument(image, 'portrait'),
        composerDraft: 'Write a new headline later',
        attachments: [{ url: attachment, name: 'Pending reference' }],
      },
      'main',
      'story',
      false,
      target,
      true,
    );
    design.canvases.find((canvas) => canvas.id === target).sourceCanvasId =
      'main';
    await pg.query('UPDATE campaigns SET payload=$1 WHERE id=$2', [
      JSON.stringify(design),
      design.id,
    ]);
    await pg.query('UPDATE revisions SET payload=$1 WHERE campaign_id=$2', [
      JSON.stringify(design),
      design.id,
    ]);
    const original = requestFor(design);
    const queued = await runAsUser(user, () =>
      enqueueGeneration(
        {
          ...original,
          brief: 'Create a completely different poster',
          newIdea: true,
          sourceUrl: attachment,
          assets: [attachment],
          format: 'story',
          job: { ...original.job, kind: 'format', targetCanvasId: target },
        },
        'http://localhost',
      ),
    );
    const row = (
      await pg.query(
        'SELECT request_payload,source_payload FROM generation_jobs WHERE id=$1',
        [queued.id],
      )
    ).rows[0];
    assert.equal(row.request_payload.sourceUrl, image);
    assert.equal(row.request_payload.newIdea, false);
    assert.deepEqual(row.request_payload.assets, []);
    assert.deepEqual(row.request_payload.comments, []);
    assert.equal(row.request_payload.format, 'story');
    assert.equal(
      row.source_payload.composerDraft,
      'Write a new headline later',
    );
    assert.deepEqual(row.source_payload.attachments, design.attachments);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('a queued generation survives the request, runs once, and retains its result until acknowledged', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  const messages = [];
  state.queue = {
    async send(body) {
      messages.push(body);
    },
  };
  try {
    const design = await savedDesign(pg);
    const input = requestFor(design);
    const queued = await runAsUser(user, () =>
      enqueueGeneration(input, 'https://staging.irsal.ai'),
    );
    assert.equal(queued.status, 'queued');
    assert.deepEqual(messages, [{ id: queued.id }]);
    assert.deepEqual(await runAsUser(user, () => listGenerationJobs()), [
      queued,
    ]);

    let imageCalls = 0;
    const outcome = await processGenerationJob(queued.id, {
      db,
      async execute(value, origin, progress) {
        imageCalls++;
        assert.equal(requestUser().id, 'owner');
        assert.equal(origin, 'https://staging.irsal.ai');
        assert.equal(value.current, undefined);
        progress('Creating your design…');
        return Response.json({
          event: design.event,
          document: {
            ...design.document,
            layers: [
              {
                id: 'image',
                type: 'image',
                x: 0,
                y: 0,
                width: 1080,
                height: 1350,
                src: '/api/assets/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
              },
            ],
          },
          message: 'Your design is ready.',
          reflow: false,
          timings: { image_ms: 1200, server_total_ms: 1250 },
        });
      },
    });
    assert.equal(outcome, 'done');
    assert.equal(imageCalls, 1);
    assert.equal(
      await processGenerationJob(queued.id, { db, execute() {} }),
      'done',
    );
    assert.equal(imageCalls, 1);

    const completed = await runAsUser(user, () => readGenerationJob(queued.id));
    assert.equal(completed.status, 'succeeded');
    assert.equal(
      completed.result.document.layers[0].src.startsWith('/api/assets/'),
      true,
    );
    assert.equal(completed.result.timings.image_ms, 1200);
    assert.ok(completed.totalMs >= 0);
    const claim = await runAsUser(user, () => claimGenerationJob(queued.id));
    await assert.rejects(
      runAsUser(user, () => claimGenerationJob(queued.id)),
      (error) => error.status === 409,
    );
    assert.deepEqual(
      await runAsUser(user, () => consumeGenerationJob(queued.id, claim.token)),
      { consumed: queued.id },
    );
    assert.deepEqual(await runAsUser(user, () => listGenerationJobs()), []);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('an accepted request retries Queue dispatch and no longer depends on later folder state', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  const campaignId = '33333333-3333-4333-a333-333333333333';
  let sends = 0;
  const messages = [];
  state.queue = {
    async send(body) {
      sends++;
      if (sends === 1) throw new Error('temporary Queue outage');
      messages.push(body);
    },
  };
  try {
    const design = await savedDesign(pg, campaignId);
    const queued = await runAsUser(user, () =>
      enqueueGeneration(requestFor(design), 'https://staging.irsal.ai'),
    );
    const stored = await pg.query(
      `SELECT enqueued_at,request_payload::text,source_payload::text
       FROM generation_jobs WHERE id=$1`,
      [queued.id],
    );
    assert.equal(stored.rows[0].enqueued_at, null);
    assert.equal(JSON.parse(stored.rows[0].request_payload).campaignId, null);
    assert.equal(
      JSON.parse(stored.rows[0].request_payload).campaignContext.name,
      'Queued campaign',
    );
    assert.deepEqual(
      JSON.parse(stored.rows[0].request_payload).campaignContext.selection,
      { colors: false, icon: false, logo: false, sponsorLogos: false },
    );
    assert.equal(
      JSON.parse(stored.rows[0].source_payload).campaignId,
      campaignId,
    );

    await pg.query('DELETE FROM campaign_groups WHERE id=$1', [campaignId]);
    const pending = await runAsUser(user, () => readGenerationJob(queued.id));
    assert.equal(pending.status, 'queued');
    assert.equal(sends, 2);
    assert.deepEqual(messages, [{ id: queued.id }]);
    const dispatched = await pg.query(
      'SELECT enqueued_at FROM generation_jobs WHERE id=$1',
      [queued.id],
    );
    assert.ok(dispatched.rows[0].enqueued_at);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});

test('request IDs deduplicate dispatch and an expired running lease fails closed without another paid call', async () => {
  const { pg, db } = await testDatabase();
  state.db = db;
  const messages = [];
  state.queue = {
    async send(body) {
      messages.push(body);
    },
  };
  try {
    const design = await savedDesign(pg);
    const requestId = crypto.randomUUID();
    const input = requestFor(design, requestId);
    const first = await runAsUser(user, () =>
      enqueueGeneration(input, 'https://irsal.ai'),
    );
    const duplicate = await runAsUser(user, () =>
      enqueueGeneration(input, 'https://irsal.ai'),
    );
    assert.equal(duplicate.id, first.id);
    assert.equal(messages.length, 1);

    await pg.query(
      `UPDATE generation_jobs SET status='running',lease_until=now()+interval '1 minute'
       WHERE id=$1`,
      [first.id],
    );
    let calls = 0;
    const services = {
      db,
      async execute() {
        calls++;
        return Response.json({});
      },
    };
    assert.equal(await processGenerationJob(first.id, services), 'retry');
    await pg.query(
      `UPDATE generation_jobs SET lease_until=now()-interval '1 second'
       WHERE id=$1`,
      [first.id],
    );
    const failed = await runAsUser(user, () => readGenerationJob(first.id));
    assert.equal(failed.status, 'failed');
    assert.equal(failed.failure.failedStage, 'interrupted');
    assert.equal(await processGenerationJob(first.id, services), 'done');
    assert.equal(calls, 0);
  } finally {
    state.db = null;
    state.queue = null;
    await pg.close();
  }
});
