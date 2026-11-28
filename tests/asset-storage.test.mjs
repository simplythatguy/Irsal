import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { testDatabase } from './fixtures/postgres.mjs';
import { assetState } from './fixtures/asset-storage-transport.mjs';
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.endsWith('/lib/asset-storage.ts') &&
      ['./server', './request-user'].includes(specifier)
    )
      return {
        url: new URL('./fixtures/asset-storage-transport.mjs', import.meta.url)
          .href,
        shortCircuit: true,
      };
    return next(specifier, context);
  },
});
const { putOwnedAsset, discardOwnedAsset } =
  await import('../lib/asset-storage.ts');
test('registered objects are immutable, scoped to their owner, and failed removals stay retryable', async () => {
  const { pg, db } = await testDatabase();
  assetState.db = db;
  assetState.user = { id: 'owner' };
  const writes = [];
  let failDelete = false;
  assetState.files = {
    async put(key, bytes, options) {
      writes.push({ key, owner: options.customMetadata.ownerId });
    },
    async delete() {
      if (failDelete) throw new Error('R2 unavailable');
    },
  };
  try {
    await putOwnedAsset('image', new Uint8Array([1]), {
      customMetadata: { ownerId: 'team' },
    });
    assert.deepEqual(writes, [{ key: 'image', owner: 'owner' }]);
    assert.equal(
      (await pg.query("SELECT state FROM stored_assets WHERE key='image'"))
        .rows[0].state,
      'ready',
    );
    await assert.rejects(putOwnedAsset('image', new Uint8Array([2]), {}), {
      status: 409,
    });
    await discardOwnedAsset('image', 'team');
    assert.equal(
      (await pg.query('SELECT * FROM stored_assets')).rows.length,
      1,
    );
    failDelete = true;
    await assert.rejects(discardOwnedAsset('image'));
    assert.equal(
      (
        await pg.query(
          "SELECT state,lease_until<=now() AS expired FROM stored_assets WHERE key='image'",
        )
      ).rows[0].expired,
      true,
    );
    failDelete = false;
    await discardOwnedAsset('image');
    assert.equal(
      (await pg.query('SELECT * FROM stored_assets')).rows.length,
      0,
    );
  } finally {
    await pg.close();
  }
});
test('account closure during an R2 write prevents finalization and removes the late object', async () => {
  const { pg, db } = await testDatabase();
  assetState.db = db;
  assetState.user = { id: 'owner' };
  const removed = [];
  assetState.files = {
    async put() {
      await pg.exec("UPDATE studio_users SET enabled=0 WHERE id='owner'");
    },
    async delete(key) {
      removed.push(key);
    },
  };
  try {
    await assert.rejects(putOwnedAsset('late', new Uint8Array([1]), {}), {
      status: 403,
    });
    assert.deepEqual(removed, ['late']);
    assert.equal(
      (await pg.query('SELECT * FROM stored_assets')).rows.length,
      0,
    );
    await assert.rejects(putOwnedAsset('later', new Uint8Array([1]), {}));
  } finally {
    await pg.close();
  }
});
