import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { compileFunction } from 'node:vm';
import ts from 'typescript';

registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier.startsWith('.') &&
        !context.parentURL?.includes('/node_modules/') &&
        !extname(specifier)
        ? specifier + '.ts'
        : specifier,
      context,
    );
  },
});
const { blankCampaign } = await import('../lib/document.ts');
const { canvasesFor, removeCanvas, selectCanvas } =
  await import('../lib/canvases.ts');
const { imageDocument } = await import('../lib/image-design.ts');
const { setShareType, setShareAccount, ShareWorkQueue } =
  await import('../lib/share-review.ts');
const { shareCarouselInferenceScope, validShareCarouselInference } =
  await import('../lib/share-carousel-inference.ts');

globalThis.fetch = async () => {
  throw Error('Network forbidden in native carousel regression tests');
};

// Run the real callback and its real layout lifetime/scope effects. Only their
// React/native host and deferred API transport are substituted, as in the R2 replay.
const file = new URL('../components/studio/social-share.tsx', import.meta.url);
const source = ts.createSourceFile(
  file.pathname,
  readFileSync(file, 'utf8'),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const flow = source.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'ShareFlow',
);
const callback = flow.body.statements.find(
  (node) =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'inferCarousel',
);
const effects = flow.body.statements.filter(
  (node) =>
    ts.isExpressionStatement(node) &&
    ts.isCallExpression(node.expression) &&
    node.expression.expression.getText(source) === 'useLayoutEffect' &&
    /carouselAccounts\.current|const requests = inferred\.current/.test(
      node.getText(source),
    ),
);
assert.ok(callback, 'extract the production inferCarousel callback');
assert.equal(
  effects.length,
  2,
  'include the production scope and unmount guards',
);
const compiled = ts.transpileModule(
  [...effects, callback].map((node) => node.getText(source)).join('\n'),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  },
).outputText;
const bind = compileFunction(
  'with (scope) { ' + compiled + '; return inferCarousel; }',
  ['scope'],
);

const account = {
  id: 'owned-instagram',
  name: 'Library',
  platform: 'instagram',
  provider: 'zernio',
  profileId: 'library-profile',
  groupId: 'library-group',
  placementId: null,
  connectionName: 'Library',
  status: 'active',
};
const destinationId = 'carousel-draft';
const inferredIds = ['program', 'announcement'];
function event() {
  const base = blankCampaign(
    'Workshop',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  );
  const posters = ['announcement', 'program', 'reminder'].map((id, index) => ({
    id,
    name: id,
    format: 'square',
    generation: { pipeline: 'image', timings: {}, jobId: `job-${id}` },
    document: imageDocument(
      `/api/assets/${index + 1}1111111-1111-4111-8111-111111111111`,
      'square',
    ),
  }));
  const current = {
    ...base,
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    revision: 7,
    canvases: posters,
    activeCanvasId: posters[0].id,
    canvasFormat: 'square',
    document: posters[0].document,
    generation: posters[0].generation,
  };
  return setShareAccount(
    setShareType(current, account, 'carousel', true, destinationId),
    account,
    true,
  );
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function fixture(initial = event()) {
  let current = initial,
    inferring = [],
    beforeChange,
    saveGate;
  const requests = [],
    writes = [],
    captions = [],
    errors = [],
    layouts = [];
  const scope = {
    campaign: current,
    allAccounts: [account],
    accountChoice: {
      status: 'resolved',
      eventId: current.id,
      organizationId: current.campaignId,
      accountIds: null,
      source: 'unset',
      refreshing: false,
      error: '',
    },
    campaignRef: { current },
    inferred: { current: new Map() },
    mounted: { current: true },
    carouselAccounts: { current: null },
    services: { ai: true },
    shareCarouselInferenceScope,
    validShareCarouselInference,
    setInferring(update) {
      inferring = update(inferring);
    },
    useLayoutEffect(effect) {
      layouts.push(effect);
    },
    queue: new ShareWorkQueue(),
    onSave: async () => {
      const saved = structuredClone(current);
      if (saveGate) await saveGate.promise;
      return saved;
    },
    api: async (url, init) => {
      const gate = deferred();
      requests.push({ url, body: JSON.parse(init.body), ...gate });
      return gate.promise;
    },
    onChange: (update) => {
      beforeChange?.();
      const next = update(current);
      if (next !== current) {
        current = next;
        writes.push(structuredClone(next));
      }
    },
    generateCaption: async (snapshot, id) => {
      captions.push({ snapshot, id });
    },
    message: (error) => error.message,
    toast: { error: (message) => errors.push(message) },
  };
  const infer = bind(scope);
  const commit = () => {
    scope.campaign = current;
    scope.campaignRef.current = current;
    layouts[0]();
  };
  commit();
  const unmount = layouts[1]();
  const f = {
    scope,
    requests,
    writes,
    captions,
    errors,
    infer,
    commit,
    unmount,
    current: () => current,
    inferring: () => inferring,
    edit: (update, render = true) => {
      current = update(current);
      if (render) commit();
    },
    beforeChange: (update) => {
      beforeChange = update;
    },
    deferSave: () => {
      saveGate = deferred();
      return saveGate;
    },
    async start() {
      const previous = requests.length;
      const done = infer(destinationId);
      for (let tick = 0; requests.length === previous && tick < 20; tick++)
        await Promise.resolve();
      assert.equal(
        requests.length,
        previous + 1,
        'native inference reached the deferred local API',
      );
      return { done, ...requests.at(-1) };
    },
  };
  return f;
}
const changeDestination = (c, update) => ({
  ...c,
  destinations: c.destinations.map((d) =>
    d.id === destinationId ? update(d) : d,
  ),
});
function unchanged(f, expected) {
  assert.deepEqual(f.current(), expected);
  assert.equal(f.writes.length, 0, 'no native Event mutation');
  assert.equal(
    f.captions.length,
    0,
    'no caption work from an obsolete inference',
  );
  assert.deepEqual(f.inferring(), []);
  assert.equal(
    f.scope.inferred.current.size,
    0,
    'the request marker permits retry',
  );
}

test('native inference keeps exact returned order and tolerates caption-only autosave revisions', async () => {
  const f = fixture(),
    request = await f.start();
  assert.equal(request.body.revision, 7);
  f.edit((c) =>
    changeDestination({ ...c, revision: 8, updatedAt: 'later' }, (d) => ({
      ...d,
      caption: 'A newer manual caption.',
      options: { ...d.options, captionScope: 'caption-only' },
    })),
  );
  request.resolve({ canvasIds: inferredIds });
  await request.done;
  assert.equal(f.writes.length, 1);
  assert.deepEqual(f.current().destinations[0].canvasIds, inferredIds);
  assert.equal(f.current().destinations[0].caption, 'A newer manual caption.');
  assert.equal(f.current().revision, 8);
  assert.equal(f.captions.length, 1);
  assert.deepEqual(f.captions[0].snapshot, f.current());
  assert.deepEqual(f.errors, []);
});

test('R2 reproduction: removing program then unmounting Share never writes the late selection', async () => {
  const f = fixture(),
    request = await f.start();
  f.edit((c) => removeCanvas(c, 'program'), false);
  f.scope.mounted.current = false;
  f.unmount();
  const expected = structuredClone(f.current());
  request.resolve({ canvasIds: inferredIds });
  await request.done;
  assert.deepEqual(
    canvasesFor(f.current()).map((c) => c.id),
    ['announcement', 'reminder'],
  );
  assert.deepEqual(f.current(), expected);
  assert.equal(f.writes.length, 0);
  assert.equal(f.captions.length, 0);
  assert.equal(f.scope.inferred.current.size, 0);
});

const changes = {
  'removed poster': (c) => removeCanvas(c, 'program'),
  'refreshed poster pixels': (c) => ({
    ...c,
    canvases: c.canvases.map((p) =>
      p.id === 'program'
        ? { ...p, document: imageDocument('/api/assets/refreshed', 'square') }
        : p,
    ),
  }),
  'refreshed active poster': (c) => ({
    ...c,
    document: imageDocument('/api/assets/refreshed-active', 'square'),
  }),
  'new generation provenance': (c) => ({
    ...c,
    canvases: c.canvases.map((p) =>
      p.id === 'program'
        ? { ...p, generation: { ...p.generation, jobId: 'different-job' } }
        : p,
    ),
  }),
  'changed poster purpose': (c) => ({
    ...c,
    canvases: c.canvases.map((p) =>
      p.id === 'program' ? { ...p, name: 'Unrelated workshop' } : p,
    ),
  }),
  'changed source family': (c) => ({
    ...c,
    canvases: c.canvases.map((p) =>
      p.id === 'program' ? { ...p, sourceCanvasId: 'announcement' } : p,
    ),
  }),
  'changed Event facts': (c) => ({
    ...c,
    event: { ...c.event, title: 'Another event' },
  }),
  'manual custom selection and order': (c) =>
    changeDestination(c, (d) => ({
      ...d,
      canvasIds: ['reminder', 'announcement'],
    })),
  'manual group and order': (c) => ({
    ...c,
    carouselGroups: [
      { id: 'manual', name: 'Manual', canvasIds: ['reminder', 'announcement'] },
    ],
  }),
  'explicit group binding': (c) =>
    changeDestination(c, (d) => ({
      ...d,
      options: { ...d.options, carouselGroupId: 'manual' },
    })),
  'changed destination account': (c) =>
    changeDestination(c, (d) => ({ ...d, accountId: 'different-account' })),
  'changed post type': (c) =>
    changeDestination(c, (d) => ({
      ...d,
      options: { ...d.options, postType: 'post' },
    })),
  'changed placement': (c) =>
    changeDestination(c, (d) => ({ ...d, placement: 'story' })),
  'disabled destination': (c) =>
    changeDestination(c, (d) => ({ ...d, enabled: false })),
  'removed destination': (c) => ({ ...c, destinations: [] }),
  'deselected account': (c) => ({
    ...c,
    shareDraft: { ...c.shareDraft, accountIds: [] },
  }),
  'changed Event account override': (c) => ({
    ...c,
    organizationOverrides: { connectedAccountIds: [] },
  }),
  'changed organization': (c) => ({ ...c, campaignId: 'another-organization' }),
  'switched Event': (c) => ({ ...c, id: 'another-event' }),
};
for (const [name, change] of Object.entries(changes)) {
  test(`native inference rejects ${name} while the response is pending`, async () => {
    const f = fixture(),
      request = await f.start();
    f.edit(change);
    const expected = structuredClone(f.current());
    request.resolve({ canvasIds: inferredIds });
    await request.done;
    unchanged(f, expected);
  });
}

for (const name of [
  'removed poster',
  'refreshed active poster',
  'manual custom selection and order',
  'manual group and order',
  'changed destination account',
  'changed post type',
  'changed Event account override',
]) {
  test(`native onChange current-Event race rejects ${name} even before Share rerenders`, async () => {
    const f = fixture(),
      request = await f.start();
    f.beforeChange(() => f.edit(changes[name], false));
    const expected = changes[name](structuredClone(f.current()));
    request.resolve({ canvasIds: inferredIds });
    await request.done;
    unchanged(f, expected);
    assert.deepEqual(
      f.scope.campaignRef.current.destinations[0].canvasIds,
      [],
      'no optimistic ref adoption',
    );
  });
}

for (const change of ['disconnected', 'excluded', 'unresolved', 'rebound']) {
  test(`native inference rejects an account that becomes ${change}`, async () => {
    const f = fixture(),
      request = await f.start();
    if (change === 'disconnected')
      f.scope.allAccounts = [{ ...account, status: 'inactive' }];
    if (change === 'excluded')
      f.scope.accountChoice = { ...f.scope.accountChoice, accountIds: [] };
    if (change === 'unresolved')
      f.scope.accountChoice = { ...f.scope.accountChoice, status: 'loading' };
    if (change === 'rebound')
      f.scope.allAccounts = [{ ...account, profileId: 'another-profile' }];
    f.commit();
    const expected = structuredClone(f.current());
    request.resolve({ canvasIds: inferredIds });
    await request.done;
    unchanged(f, expected);
  });
}

test('layout unmount cleanup rejects a response before passive mounted cleanup runs', async () => {
  const f = fixture(),
    request = await f.start();
  const expected = structuredClone(f.current());
  f.unmount();
  assert.equal(
    f.scope.mounted.current,
    true,
    'passive cleanup has not run yet',
  );
  request.resolve({ canvasIds: inferredIds });
  await request.done;
  assert.deepEqual(f.current(), expected);
  assert.equal(f.writes.length, 0);
  assert.equal(f.captions.length, 0);
});

test('a temporary manual selection or deselection retires the old request even after restoring an empty draft', async () => {
  for (const change of [
    changes['manual custom selection and order'],
    changes['disabled destination'],
  ]) {
    const f = fixture(),
      request = await f.start(),
      original = structuredClone(f.current());
    f.edit(change);
    f.edit(() => structuredClone(original));
    request.resolve({ canvasIds: inferredIds });
    await request.done;
    unchanged(f, original);
  }
});

test('switching the active Canvas without changing poster evidence keeps inference valid', async () => {
  const f = fixture(),
    request = await f.start();
  f.edit((c) => selectCanvas(c, 'reminder'));
  request.resolve({ canvasIds: inferredIds });
  await request.done;
  assert.deepEqual(f.current().destinations[0].canvasIds, inferredIds);
  assert.equal(f.current().activeCanvasId, 'reminder');
});

for (const canvasIds of [
  ['missing', 'announcement'],
  ['program', 'program'],
  ['program'],
  null,
]) {
  test(`invalid returned selection ${JSON.stringify(canvasIds)} is rejected without filtering or caption work`, async () => {
    const f = fixture(),
      request = await f.start(),
      expected = structuredClone(f.current());
    request.resolve({ canvasIds });
    await request.done;
    unchanged(f, expected);
    assert.equal(f.errors.length, 1);
    const retry = await f.start();
    retry.resolve({ canvasIds: inferredIds });
    await retry.done;
    assert.deepEqual(f.current().destinations[0].canvasIds, inferredIds);
  });
}

test('eligible returned IDs only: incomplete/incompatible posters and Instagram oversized responses fail closed', async () => {
  for (const variant of ['incomplete', 'incompatible', 'oversized']) {
    const c = event();
    if (variant === 'incomplete')
      c.canvases[1].document = blankCampaign().document;
    if (variant === 'incompatible') {
      c.canvases[1].format = 'custom';
      c.canvases[1].document.customSize = { width: 100, height: 100 };
    }
    if (variant === 'oversized') {
      for (let i = 3; i < 12; i++)
        c.canvases.push({ ...c.canvases[1], id: `extra-${i}` });
    }
    const f = fixture(c),
      request = await f.start(),
      expected = structuredClone(f.current());
    request.resolve({
      canvasIds:
        variant === 'oversized' ? c.canvases.map((p) => p.id) : inferredIds,
    });
    await request.done;
    unchanged(f, expected);
    assert.equal(f.errors.length, 1);
  }
});

test('stale, failed and empty inference can each retry the same destination; pending requests are deduplicated', async () => {
  for (const outcome of ['stale', 'error', 'empty']) {
    const f = fixture(),
      first = await f.start();
    await f.infer(destinationId);
    assert.equal(f.requests.length, 1);
    if (outcome === 'stale') f.edit((c) => removeCanvas(c, 'program'));
    const expected = structuredClone(f.current());
    if (outcome === 'error') first.reject(Error('Try again.'));
    else first.resolve({ canvasIds: outcome === 'empty' ? [] : inferredIds });
    await first.done;
    unchanged(f, expected);
    const retry = await f.start();
    retry.resolve({ canvasIds: ['reminder', 'announcement'] });
    await retry.done;
    assert.equal(f.requests.length, 2);
    assert.deepEqual(f.current().destinations[0].canvasIds, [
      'reminder',
      'announcement',
    ]);
    assert.equal(f.captions.length, 1);
  }
});

test('changed evidence or unmount during source save prevents the inference API request', async () => {
  for (const action of ['remove', 'unmount']) {
    const f = fixture(),
      gate = f.deferSave(),
      done = f.infer(destinationId);
    if (action === 'remove') f.edit((c) => removeCanvas(c, 'program'));
    else f.unmount();
    const expected = structuredClone(f.current());
    gate.resolve();
    await done;
    assert.equal(f.requests.length, 0);
    assert.deepEqual(f.current(), expected);
    assert.equal(f.writes.length, 0);
    assert.equal(f.captions.length, 0);
  }
});

test('a queued obsolete inference never starts its API request', async () => {
  const f = fixture(),
    gate = deferred();
  const blockers = ['first', 'second'].map((key) =>
    f.scope.queue.run(key, () => gate.promise),
  );
  const done = f.infer(destinationId);
  await Promise.resolve();
  f.edit((c) => removeCanvas(c, 'program'));
  const expected = structuredClone(f.current());
  gate.resolve();
  await Promise.all([...blockers, done]);
  assert.equal(f.requests.length, 0);
  unchanged(f, expected);
});

test('a deferred native update fails closed without starting caption work', async () => {
  const f = fixture(),
    request = await f.start();
  let deferredUpdate;
  f.scope.onChange = (update) => {
    deferredUpdate = update;
  };
  request.resolve({ canvasIds: inferredIds });
  await request.done;
  f.edit((c) => removeCanvas(c, 'program'), false);
  const expected = f.current();
  assert.equal(deferredUpdate(expected), expected);
  unchanged(f, expected);
});
