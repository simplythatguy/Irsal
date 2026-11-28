import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { neonConfig } from '@neondatabase/serverless';
import {
  openLocalDatabase,
  serveLocalDatabase,
} from '../scripts/local-database.mjs';
import { connectPostgres } from '../lib/postgres.ts';

const pg = await openLocalDatabase();
const server = await serveLocalDatabase(pg);
neonConfig.fetchEndpoint = (host, port) => `http://${host}:${port}/sql`;
const db = connectPostgres(server.url);
test.after(async () => {
  await server.close();
  await pg.close();
});

test('every checked-in migration applies unchanged', async () => {
  const files = (await readdir(new URL('../db/postgres/', import.meta.url)))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const { results } = await db
    .prepare('SELECT name FROM schema_migrations ORDER BY name')
    .all();
  assert.deepEqual(
    results.map((row) => row.name),
    files,
  );
});

test('the production driver reads PGlite values as it reads Neon', async () => {
  await db
    .prepare('INSERT INTO studio_users(id,email) VALUES(?,?)')
    .bind('reader', 'reader@example.test')
    .run();
  const row = await db
    .prepare(
      "SELECT id, enabled, now() AS at, 5::int8 AS big, '{\"a\":[1]}'::jsonb AS doc FROM studio_users WHERE id=?",
    )
    .bind('reader')
    .first();
  assert.equal(row.id, 'reader');
  assert.equal(row.enabled, 1);
  assert.ok(row.at instanceof Date);
  assert.equal(row.big, '5');
  assert.deepEqual(row.doc, { a: [1] });
  const update = await db
    .prepare('UPDATE studio_users SET enabled=0 WHERE id=?')
    .bind('reader')
    .run();
  assert.equal(update.meta.changes, 1);
});

test('a failed batch rolls back and reports the PostgreSQL error', async () => {
  const insert = (id) =>
    db
      .prepare('INSERT INTO studio_users(id,email) VALUES(?,?)')
      .bind(id, `${id}@example.test`);
  await assert.rejects(
    db.batch([insert('batch'), insert('batch')]),
    (error) => error.code === '23505',
  );
  assert.equal(
    await db
      .prepare('SELECT id FROM studio_users WHERE id=?')
      .bind('batch')
      .first(),
    null,
  );
});

test('requests without the exact connection string are refused', async () => {
  const endpoint = server.url.replace(/^postgresql:\/\/[^@]+@/, 'http://');
  const body = JSON.stringify({ query: 'SELECT 1', params: [] });
  const anonymous = await fetch(endpoint.replace(/\/irsal$/, '/sql'), {
    method: 'POST',
    body,
  });
  assert.equal(anonymous.status, 403);
  const guessed = await fetch(endpoint.replace(/\/irsal$/, '/sql'), {
    method: 'POST',
    headers: {
      'Neon-Connection-String': server.url.replace(/:[^:@]+@/, ':guess@'),
    },
    body,
  });
  assert.equal(guessed.status, 403);
});
