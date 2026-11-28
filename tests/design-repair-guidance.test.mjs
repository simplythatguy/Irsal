import test from 'node:test';
import assert from 'node:assert/strict';
import {
  duplicatePatchTargets,
  assertUniquePatchTargets,
  generateWithUniquePatches,
} from '../lib/design-repair-guidance.ts';

test('rejects the observed repeated edit IDs instead of claiming all changes applied', () => {
  assert.deepEqual(
    duplicatePatchTargets([
      { id: 'visual-0' },
      { id: 'subtitle' },
      { id: 'subtitle' },
    ]),
    ['portrait:subtitle'],
  );
  assert.throws(
    () =>
      assertUniquePatchTargets(
        Array.from({ length: 60 }, () => ({ id: 'visual-0' })),
      ),
    /one patch per layer/,
  );
});

test('the same layer may be adapted once per distinct format', () => {
  assert.doesNotThrow(() =>
    assertUniquePatchTargets([
      { id: 'title', format: 'square' },
      { id: 'title', format: 'story' },
    ]),
  );
  assert.deepEqual(duplicatePatchTargets([]), []);
});

test('duplicate patch recovery retries only the correction, once, with specific targets', async () => {
  let calls = 0;
  const result = await generateWithUniquePatches(
    async (corrections) => {
      calls++;
      if (calls === 1) return { changes: [{ id: 'title' }, { id: 'title' }] };
      assert.match(corrections[0], /portrait:title/);
      return { changes: [{ id: 'title' }] };
    },
    (r) => r.changes,
  );
  assert.equal(calls, 2);
  assert.equal(result.changes.length, 1);
  calls = 0;
  await assert.rejects(
    generateWithUniquePatches(
      async () => {
        calls++;
        return [{ id: 'x' }, { id: 'x' }];
      },
      (r) => r,
    ),
    /unchanged/,
  );
  assert.equal(calls, 2);
});
