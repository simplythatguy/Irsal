import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { requestUser, runAsUser } from '../lib/request-user.ts';
import { sealOAuthState, readOAuthState } from '../lib/oauth-state.ts';

test('Google OAuth requires an untampered, unexpired cookie matching the returned state', async () => {
  const password = 'test-only-password-with-at-least-32-characters';
  const state = {
    state: crypto.randomUUID(),
    codeVerifier: 'a'.repeat(43),
    expiresAt: Date.now() + 600000,
  };
  const cookie = await sealOAuthState(state, password);
  assert.deepEqual(await readOAuthState(cookie, state.state, password), state);
  assert.equal(await readOAuthState(cookie, 'wrong-state', password), null);
  assert.equal(
    await readOAuthState(cookie, state.state, 'wrong-password'),
    null,
  );
  assert.equal(
    await readOAuthState('x' + cookie.slice(1), state.state, password),
    null,
  );
  const expired = await sealOAuthState(
    { ...state, expiresAt: Date.now() - 1 },
    password,
  );
  assert.equal(await readOAuthState(expired, state.state, password), null);
});

test('simultaneous asynchronous requests retain separate ownership contexts', async () => {
  assert.throws(() => requestUser());
  const result = await Promise.all(
    ['owner', 'team'].map((id) =>
      runAsUser({ id }, async () => {
        await new Promise((resolve) =>
          setTimeout(resolve, id === 'owner' ? 10 : 1),
        );
        return requestUser().id;
      }),
    ),
  );
  assert.deepEqual(result, ['owner', 'team']);
  assert.throws(() => requestUser());
});

test('authentication migration preserves existing designs under the original owner and grants no sign-in access', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON');
    for (const name of [
      '0000_silly_phantom_reporter',
      '0001_violet_piledriver',
    ])
      db.exec(
        readFileSync(
          new URL('../drizzle/' + name + '.sql', import.meta.url),
          'utf8',
        ),
      );
    db.prepare(
      'INSERT INTO campaign_groups(id,name,updated_at) VALUES(?,?,?)',
    ).run('folder', 'Existing folder', '2026-09-12');
    db.prepare(
      'INSERT INTO campaigns(id,name,payload,revision,updated_at,group_id) VALUES(?,?,?,?,?,?)',
    ).run(
      'design',
      'Existing design',
      '{"editable":true}',
      3,
      '2026-09-12',
      'folder',
    );
    db.prepare(
      'INSERT INTO revisions(id,campaign_id,revision,payload,created_at) VALUES(?,?,?,?,?)',
    ).run('revision', 'design', 3, '{"editable":true}', '2026-09-12');
    db.exec(
      readFileSync(
        new URL('../drizzle/0002_lowly_brother_voodoo.sql', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(
      db.prepare('SELECT owner_id FROM campaigns').get().owner_id,
      'irsal-owner',
    );
    assert.equal(
      db.prepare('SELECT owner_id FROM campaign_groups').get().owner_id,
      'irsal-owner',
    );
    assert.equal(
      db.prepare('SELECT payload FROM revisions').get().payload,
      '{"editable":true}',
    );
    assert.equal(
      db.prepare('SELECT COUNT(*) AS count FROM studio_users').get().count,
      0,
    );
    assert.equal(
      db
        .prepare(
          "SELECT COUNT(*) AS count FROM campaigns WHERE owner_id='irsal-team'",
        )
        .get().count,
      0,
    );
  } finally {
    db.close();
  }
});
