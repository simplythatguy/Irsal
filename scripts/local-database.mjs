// Local PostgreSQL for keyless development: PGlite behind the small HTTP
// protocol the Neon serverless driver speaks, so the Worker keeps using the
// production driver, SQL and type parsing unchanged.
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { migrate } from './migrate-postgres.mjs';

const ERROR_FIELDS = [
  'severity',
  'code',
  'detail',
  'hint',
  'position',
  'internalPosition',
  'internalQuery',
  'where',
  'schema',
  'table',
  'column',
  'dataType',
  'constraint',
  'file',
  'line',
  'routine',
];

export async function openLocalDatabase(dataDir) {
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const pg = new PGlite({ dataDir, extensions: { pg_trgm } });
  await pg.exec("SET TimeZone='UTC'");
  // The migration runner sends whole files as one parameterless query.
  await migrate({
    query: async (text, params) =>
      params ? pg.query(text, params) : (await pg.exec(text)).at(-1),
  });
  return pg;
}

async function rawTextParsers(pg) {
  const { rows } = await pg.query('SELECT oid FROM pg_type');
  return Object.fromEntries(rows.map(({ oid }) => [oid, (text) => text]));
}

function neonResult(result) {
  return {
    command: result.command ?? 'SELECT',
    rowCount:
      result.command && result.command !== 'SELECT'
        ? (result.affectedRows ?? result.rows.length)
        : result.rows.length,
    fields: result.fields.map(({ name, dataTypeID }) => ({ name, dataTypeID })),
    rows: result.rows,
    rowAsArray: true,
  };
}

/** Answers only callers holding the exact connection string, which carries a
 * random password; browsers cannot set that header on a cross-site request. */
export async function serveLocalDatabase(
  pg,
  { port = 0, password = randomBytes(24).toString('hex') } = {},
) {
  let parsers = await rawTextParsers(pg);
  let url = '';
  let host = '';
  const run = async (db, { query, params }) => {
    const options = { rowMode: 'array', parsers };
    return neonResult(await db.query(query, params ?? [], options));
  };
  const server = createServer(async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (request.method !== 'POST' || !request.url?.startsWith('/sql'))
      return send(404, { message: 'Not found.' });
    if (
      request.headers.host !== host ||
      request.headers['neon-connection-string'] !== url
    )
      return send(403, { message: 'Forbidden.' });
    let body = '';
    for await (const chunk of request) body += chunk;
    try {
      const payload = JSON.parse(body);
      const result = Array.isArray(payload.queries)
        ? {
            results: await pg.transaction(async (tx) => {
              const results = [];
              for (const query of payload.queries)
                results.push(await run(tx, query));
              return results;
            }),
          }
        : await run(pg, payload);
      // Migrations can add types; refresh after any DDL so new OIDs stay raw.
      if (/\b(?:CREATE|ALTER)\s+(?:TYPE|DOMAIN|EXTENSION)\b/i.test(body))
        parsers = await rawTextParsers(pg);
      send(200, result);
    } catch (error) {
      const detail = { message: error?.message ?? String(error) };
      for (const field of ERROR_FIELDS)
        if (error?.[field] !== undefined) detail[field] = error[field];
      send(400, detail);
    }
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const address = server.address();
  host = `127.0.0.1:${address.port}`;
  url = `postgresql://irsal:${password}@${host}/irsal`;
  return {
    port: address.port,
    url,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
