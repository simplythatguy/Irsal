import test from 'node:test';
import assert from 'node:assert/strict';
import { deferred, loadModule } from './fixtures/read-state-harness.mjs';

test('entry prefetch and authenticated rendering share the complete pending module preload', async () => {
  const imported = deferred();
  let imports = 0;
  let renders = 0;
  const component = () => {
    renders += 1;
  };
  const dependencies = {};
  Object.defineProperty(dependencies, '@/components/studio/main', {
    get() {
      imports += 1;
      return imported.promise;
    },
  });
  const { loadStudioModule } = loadModule('lib/studio-entry.ts', dependencies);
  const prefetch = loadStudioModule();
  const authenticated = loadStudioModule();
  assert.equal(prefetch, authenticated);
  await new Promise(setImmediate);
  assert.equal(imports, 1);
  assert.equal(renders, 0);
  const loaded = { default: component };
  imported.resolve(loaded);
  assert.deepEqual(await Promise.all([prefetch, authenticated]), [
    loaded,
    loaded,
  ]);
  assert.equal(loadStudioModule(), prefetch);
  assert.equal(imports, 1);
  assert.equal(renders, 0);
});

test('a failed shared preload stays failed without starting another dependency preload', async () => {
  let imports = 0;
  const error = new Error('Code or stylesheet could not load.');
  const dependencies = {};
  Object.defineProperty(dependencies, '@/components/studio/main', {
    get() {
      imports += 1;
      throw error;
    },
  });
  const { loadStudioModule } = loadModule('lib/studio-entry.ts', dependencies);
  const first = loadStudioModule();
  await assert.rejects(first, (actual) => actual === error);
  const second = loadStudioModule();
  assert.equal(second, first);
  await assert.rejects(second, (actual) => actual === error);
  assert.equal(imports, 1);
});
