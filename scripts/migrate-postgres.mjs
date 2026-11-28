import { Client } from '@neondatabase/serverless';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';

export async function migrate(client) {
  await client.query('BEGIN');
  try {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('irsal-schema-migrations'))",
    );
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const files = (await readdir(new URL('../db/postgres/', import.meta.url)))
      .filter((name) => name.endsWith('.sql'))
      .sort();
    for (const name of files) {
      const sql = (
        await readFile(
          new URL('../db/postgres/' + name, import.meta.url),
          'utf8',
        )
      ).replace(/\r\n/g, '\n');
      const hash = createHash('sha256').update(sql).digest('hex');
      const existing = (
        await client.query(
          'SELECT sha256 FROM schema_migrations WHERE name=$1',
          [name],
        )
      ).rows[0];
      if (existing) {
        if (existing.sha256 !== hash)
          throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',
        [name, hash],
      );
    }
    await client.query('COMMIT');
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
  if ((await import('node:fs')).existsSync('.env.local'))
    process.loadEnvFile('.env.local');
  const url = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  if (!url)
    throw new Error('Set the private DATABASE_MIGRATION_URL before migrating.');
  const client = new Client(url);
  try {
    await client.connect();
    await migrate(client);
    console.log('PostgreSQL migrations applied. Existing records preserved.');
  } finally {
    await client.end();
  }
}
