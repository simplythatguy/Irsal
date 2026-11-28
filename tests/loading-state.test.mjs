import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { STUDIO_ROUTE_BOOT_SCRIPT } from '../lib/home-route.ts';

function boot(hash, blocked = false, search = '') {
  const storage = new Map([
    ['irsal-loading-layout-v1', 'old'],
    ['irsal-loading-layout-v2', 'old'],
    ['irsal-loading-layout-v3', 'old'],
    ['irsal-auth-layout-step', 'mfa'],
    ['saved-draft', 'keep me'],
  ]);
  const attributes = new Set([
    'data-loading-layout',
    'data-studio-session-hint',
  ]);
  const styles = new Map([['--loading-layout-image', 'old drawing']]);
  vm.runInNewContext(STUDIO_ROUTE_BOOT_SCRIPT, {
    location: { hash, search },
    URLSearchParams,
    sessionStorage: {
      removeItem(key) {
        if (blocked) throw new Error('Storage blocked');
        storage.delete(key);
      },
    },
    document: {
      documentElement: {
        setAttribute: (key) => attributes.add(key),
        removeAttribute: (key) => attributes.delete(key),
        style: { removeProperty: (key) => styles.delete(key) },
      },
    },
  });
  return { storage, attributes, styles };
}

test('the first paint selects Studio and retires old drawings without deleting drafts', () => {
  for (const hash of [
    '#studio',
    '#analytics/accounts',
    '#publishing/calendar',
    '#design/saved',
  ]) {
    const { storage, attributes, styles } = boot(hash);
    assert.deepEqual([...storage], [['saved-draft', 'keep me']]);
    assert.deepEqual([...attributes], ['data-irsal-studio-route']);
    assert.equal(styles.size, 0);
  }
});

test('blocked storage cannot prevent Studio, sign-in returns or public landing entry', () => {
  assert.ok(boot('#overview', true).attributes.has('data-irsal-studio-route'));
  assert.ok(
    boot('', true, '?auth_error=access_denied').attributes.has(
      'data-irsal-studio-route',
    ),
  );
  assert.equal(
    boot('#work', true).attributes.has('data-irsal-studio-route'),
    false,
  );
  assert.equal(boot('#overview', true).styles.size, 0);
});
