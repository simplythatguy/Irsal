import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  installOwnedAssetTransport,
  state,
} from './fixtures/owned-assets-transport.mjs';

installOwnedAssetTransport();
const { validateOwnedAssets } = await import('../lib/owned-assets.ts');
const { runAsUser } = await import('../lib/request-user.ts');
const { LEGACY_OWNER_ID } = await import('../lib/auth-policy.ts');
const owner = {
  id: 'owner',
  email: 'owner@example.test',
  workosId: 'workos_owner',
};
const id = (index) =>
  `a0000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const assetUrl = (key) => `/api/assets/${key}`;
const asset = (ownerId = owner.id) => ({ customMetadata: { ownerId } });
const asOwner = (value) => runAsUser(owner, () => validateOwnedAssets(value));

function mockAssets(keys, head = async () => asset()) {
  const registryCalls = [];
  const headCalls = [];
  state.registry = async (call) => {
    registryCalls.push(call);
    return { results: keys.map((key) => ({ key })) };
  };
  state.head = (key) => {
    headCalls.push(key);
    return head(key);
  };
  return { registryCalls, headCalls };
}

function deferred() {
  const { promise, resolve, reject } = Promise.withResolvers();
  return { promise, resolve, reject };
}

test('nested duplicates make one ready-registry query and one R2 read per exact unique URL', async () => {
  const keys = [id(1), id(2), id(3)];
  const calls = mockAssets(keys);
  await asOwner({
    source: assetUrl(keys[0]),
    override: { image: assetUrl(keys[1]) },
    studies: [{ preview: assetUrl(keys[0]) }],
    recovery: [null, { nested: [assetUrl(keys[2]), assetUrl(keys[1])] }],
    unrelated: [
      `https://other.example${assetUrl(id(4))}`,
      `${assetUrl(id(4))}?variant=1`,
      '/api/assets/not-a-key',
    ],
  });
  assert.deepEqual(calls.headCalls, keys);
  assert.deepEqual(calls.registryCalls, [
    {
      sql: "SELECT key FROM stored_assets WHERE key=ANY(?::text[]) AND owner_id=? AND state='ready'",
      ids: keys,
      ownerId: owner.id,
    },
  ]);
});

test('payloads without owned asset URLs do not access the database or R2', async () => {
  const calls = mockAssets([]);
  await asOwner({ text: 'hello', other: [undefined, 3, false] });
  assert.deepEqual(calls, { registryCalls: [], headCalls: [] });
});

test('an incomplete ready registry fails before any R2 reads', async () => {
  const calls = mockAssets([id(1)]);
  await assert.rejects(asOwner([assetUrl(id(1)), assetUrl(id(2))]), {
    message: 'Image not found or still being saved.',
    status: 404,
  });
  assert.deepEqual(calls.headCalls, []);
});

test('registry transport failures propagate and start zero R2 reads', async () => {
  const calls = mockAssets([id(1)]);
  const error = new Error('registry unavailable');
  state.registry = async () => {
    throw error;
  };
  await assert.rejects(asOwner(assetUrl(id(1))), (actual) => actual === error);
  assert.deepEqual(calls.headCalls, []);
});

test('missing objects and wrong owners each fail closed with the existing 404', async () => {
  for (const object of [null, asset('foreign')]) {
    const calls = mockAssets([id(1)], async () => object);
    await assert.rejects(asOwner(assetUrl(id(1))), {
      message: 'Image not found.',
      status: 404,
    });
    assert.deepEqual(calls.headCalls, [id(1)]);
  }
});

test('metadata-free legacy objects remain exclusive to the migrated owner', async () => {
  mockAssets([id(1)], async () => ({ customMetadata: {} }));
  await assert.rejects(asOwner(assetUrl(id(1))), { status: 404 });
  await runAsUser({ ...owner, id: LEGACY_OWNER_ID }, () =>
    validateOwnedAssets(assetUrl(id(1))),
  );
});

test('R2 work waits for registry completion and never exceeds four active reads', async () => {
  const keys = Array.from({ length: 9 }, (_, index) => id(index + 1));
  const reads = new Map(keys.map((key) => [key, deferred()]));
  const registry = deferred();
  const started = [];
  let active = 0;
  let maximumActive = 0;
  mockAssets(keys);
  state.registry = () => registry.promise;
  state.head = async (key) => {
    started.push(key);
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    try {
      return await reads.get(key).promise;
    } finally {
      active -= 1;
    }
  };
  const validation = asOwner(keys.map(assetUrl));
  assert.deepEqual(started, []);
  registry.resolve({ results: keys.map((key) => ({ key })) });
  await new Promise(setImmediate);
  assert.deepEqual(started, keys.slice(0, 4));
  reads.get(keys[0]).resolve(asset());
  await new Promise(setImmediate);
  assert.equal(started.length, 4);
  for (const key of keys.slice(1, 4)) reads.get(key).resolve(asset());
  await new Promise(setImmediate);
  assert.deepEqual(started, keys.slice(0, 8));
  for (const key of keys.slice(4, 8)) reads.get(key).resolve(asset());
  await new Promise(setImmediate);
  assert.deepEqual(started, keys);
  reads.get(keys[8]).resolve(asset());
  await validation;
  assert.equal(active, 0);
  assert.equal(maximumActive, 4);
});

test('failure drains started reads, picks input-order errors and stops later batches', async () => {
  const keys = Array.from({ length: 8 }, (_, index) => id(index + 1));
  const reads = new Map(keys.map((key) => [key, deferred()]));
  const calls = mockAssets(keys, (key) => reads.get(key).promise);
  const firstError = new ApiError('first input failed', 503);
  const laterError = new ApiError('later input failed', 502);
  let settled = false;
  const validation = asOwner(keys.map(assetUrl));
  const rejection = assert.rejects(validation, (actual) => {
    settled = true;
    return actual === firstError;
  });
  await new Promise(setImmediate);
  reads.get(keys[2]).reject(laterError);
  reads.get(keys[0]).reject(firstError);
  reads.get(keys[1]).resolve(asset());
  await new Promise(setImmediate);
  assert.equal(settled, false);
  reads.get(keys[3]).resolve(asset());
  await rejection;
  assert.equal(settled, true);
  assert.deepEqual(calls.headCalls, keys.slice(0, 4));
});

test('parallel validations keep their async request owner scopes separate', async () => {
  const requests = [];
  const registry = deferred();
  state.registry = async (call) => {
    requests.push(call);
    await registry.promise;
    return { results: call.ids.map((key) => ({ key })) };
  };
  state.head = async (key) => asset(key === id(1) ? owner.id : 'foreign');
  const foreign = { ...owner, id: 'foreign', email: 'foreign@example.test' };
  const validations = [
    asOwner(assetUrl(id(1))),
    runAsUser(foreign, () => validateOwnedAssets(assetUrl(id(2)))),
  ];
  registry.resolve();
  await Promise.all(validations);
  assert.deepEqual(
    requests.map(({ ownerId }) => ownerId),
    [owner.id, 'foreign'],
  );
});

test('missing authenticated request context fails before any R2 access', async () => {
  const calls = mockAssets([id(1)]);
  await assert.rejects(validateOwnedAssets(assetUrl(id(1))), {
    message: 'An authenticated request context is required.',
  });
  assert.deepEqual(calls, { registryCalls: [], headCalls: [] });
});
