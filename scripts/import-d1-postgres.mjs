// One-time, offline import. Run only against a new PostgreSQL database before
// routing writes to it. Source exports contain private user data: keep ignored.
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@neondatabase/serverless';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { migrate } from './migrate-postgres.mjs';

export const sourceTables = [
  'studio_users',
  'campaign_groups',
  'campaigns',
  'revisions',
  'auth_rate_limits',
];
const columns = {
  studio_users: ['id', 'email', 'workos_id', 'enabled', 'avatar_key'],
  campaign_groups: [
    'id',
    'owner_id',
    'name',
    'brand_brief',
    'pinned',
    'archived',
    'revision',
    'updated_at',
  ],
  campaigns: [
    'id',
    'owner_id',
    'name',
    'group_id',
    'payload',
    'revision',
    'updated_at',
  ],
  revisions: ['id', 'campaign_id', 'revision', 'payload', 'created_at'],
  auth_rate_limits: ['key', 'window', 'count', 'expires_at'],
};
function normalize(row) {
  const normalized = { ...row };
  if (typeof normalized.payload === 'string')
    normalized.payload = JSON.parse(normalized.payload);
  for (const key of ['window', 'expires_at'])
    if (key in normalized) normalized[key] = Number(normalized[key]);
  return normalized;
}
export function readExport(sql) {
  const sqlite = new DatabaseSync(':memory:');
  try {
    // Wrangler can export a child table before its referenced table.
    sqlite.exec('PRAGMA foreign_keys=OFF');
    sqlite.exec(sql);
    if (
      !sqlite
        .prepare('PRAGMA table_info(studio_users)')
        .all()
        .some((column) => column.name === 'avatar_key')
    )
      sqlite.exec('ALTER TABLE studio_users ADD COLUMN avatar_key text');
    if (sqlite.prepare('PRAGMA foreign_key_check').all().length)
      throw new Error(
        'The D1 export has invalid foreign keys. No data was imported.',
      );
    return Object.fromEntries(
      sourceTables.map((table) => [
        table,
        sqlite
          .prepare(
            `SELECT ${columns[table].map((name) => `"${name}"`).join(',')} FROM ${table}`,
          )
          .all(),
      ]),
    );
  } finally {
    sqlite.close();
  }
}
export async function verifyImport(client, source) {
  const counts = {};
  for (const table of sourceTables) {
    const rows = (
      await client.query(
        `SELECT ${columns[table].map((name) => `"${name}"`).join(',')} FROM ${table}`,
      )
    ).rows;
    const primary = table === 'auth_rate_limits' ? 'key' : 'id';
    const sort = (values) =>
      values
        .map(normalize)
        .sort((a, b) => a[primary].localeCompare(b[primary]));
    try {
      assert.deepEqual(sort(rows), sort(source[table]));
    } catch {
      throw new Error(
        `Imported ${table} does not match the source. Private row values were omitted.`,
      );
    }
    counts[table] = rows.length;
  }
  return counts;
}
export async function importData(client, source) {
  await migrate(client);
  await client.query('BEGIN');
  try {
    // Refuse accidental reruns against a database that already serves designs.
    const occupied = (
      await client.query('SELECT count(*)::integer AS count FROM campaigns')
    ).rows[0].count;
    if (occupied)
      throw new Error(
        'Target already contains designs. Verify it; do not overwrite a live database.',
      );
    for (const table of sourceTables) {
      const names = columns[table];
      const primary = table === 'auth_rate_limits' ? 'key' : 'id';
      for (const row of source[table]) {
        await client.query(
          `INSERT INTO ${table}(${names.map((n) => `"${n}"`).join(',')})
          VALUES(${names.map((_, i) => `$${i + 1}`).join(',')}) ON CONFLICT("${primary}") DO UPDATE SET
          ${names
            .filter((n) => n !== primary)
            .map((n) => `"${n}"=excluded."${n}"`)
            .join(',')}`,
          names.map((name) => row[name]),
        );
      }
    }
    const counts = await verifyImport(client, source);
    await client.query('COMMIT');
    return counts;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

if (
  process.argv[1] &&
  import.meta.url ===
    (await import('node:url')).pathToFileURL(process.argv[1]).href
) {
  const file = process.argv[2];
  if (!file || !process.env.DATABASE_URL)
    throw new Error(
      'Usage: DATABASE_URL=<private target> node scripts/import-d1-postgres.mjs <private.sql> [--verify]',
    );
  const source = readExport(await readFile(file, 'utf8'));
  const client = new Client(process.env.DATABASE_URL);
  try {
    await client.connect();
    console.log(
      process.argv.includes('--verify')
        ? await verifyImport(client, source)
        : await importData(client, source),
    );
  } finally {
    await client.end();
  }
}
