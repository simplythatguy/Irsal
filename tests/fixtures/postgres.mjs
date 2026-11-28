import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFile, readdir } from 'node:fs/promises';
import { PostgresDatabase } from '../../lib/postgres.ts';

const SEED_SQL = `INSERT INTO studio_users(id,email,workos_id) VALUES
  ('owner','owner@example.test','workos_owner'),('team','team@example.test','workos_team')`;
const DDL_PATTERN = /\b(?:CREATE|ALTER|DROP|GRANT|REVOKE|SET\s+ROLE)\b/i;

let cachedState = null;

async function createFreshState() {
  const rawPg = new PGlite({ extensions: { pg_trgm } });
  const migrations = new URL('../../db/postgres/', import.meta.url);
  for (const name of (await readdir(migrations))
    .filter((value) => value.endsWith('.sql'))
    .sort())
    await rawPg.exec(await readFile(new URL(name, migrations), 'utf8'));
  const tableResult = await rawPg.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations' ORDER BY tablename",
  );
  const tables = tableResult.rows.map((row) => row.tablename).join(', ');
  await rawPg.exec(SEED_SQL);

  const state = {
    rawPg,
    tables,
    dirtySchema: false,
  };

  const origExec = rawPg.exec.bind(rawPg);
  const origQuery = rawPg.query.bind(rawPg);

  rawPg.exec = async (sql, ...rest) => {
    if (typeof sql === 'string' && DDL_PATTERN.test(sql)) {
      state.dirtySchema = true;
    }
    return origExec(sql, ...rest);
  };
  rawPg.query = async (sql, ...rest) => {
    if (typeof sql === 'string' && DDL_PATTERN.test(sql)) {
      state.dirtySchema = true;
    }
    return origQuery(sql, ...rest);
  };
  rawPg.close = async () => {};

  const normalize = ({ rows, affectedRows }) => ({
    rows,
    rowCount: affectedRows ?? rows.length,
  });
  const db = new PostgresDatabase({
    async query({ text, values }) {
      return normalize(await rawPg.query(text, values));
    },
    async transaction(queries) {
      return rawPg.transaction(async (tx) => {
        const results = [];
        for (const { text, values } of queries)
          results.push(normalize(await tx.query(text, values)));
        return results;
      });
    },
  });

  state.db = db;
  return state;
}

export async function testDatabase() {
  if (!cachedState || cachedState.dirtySchema) {
    cachedState = await createFreshState();
  } else {
    try {
      await cachedState.rawPg.exec(
        `RESET ROLE; TRUNCATE ${cachedState.tables} RESTART IDENTITY CASCADE; ${SEED_SQL}`,
      );
    } catch {
      cachedState = await createFreshState();
    }
  }
  return { pg: cachedState.rawPg, db: cachedState.db };
}
