import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { connectPostgres } from '../lib/postgres.ts';
import { posterTasteCatalogSchema } from '../lib/poster-taste.ts';

// Explicit environment and connection file prevent using development or live
// database credentials accidentally. No application identities are modified.
const { values } = parseArgs({
  options: {
    corpus: { type: 'string' },
    connection: { type: 'string' },
    'database-host': { type: 'string' },
    production: { type: 'boolean', default: false },
    local: { type: 'boolean', default: false },
    'state-path': {
      type: 'string',
      default: process.env.IRSAL_STATE_PATH || '.wrangler/state',
    },
    'corpus-hash': { type: 'string' },
    run: { type: 'boolean', default: false },
  },
});
if (
  values.production === values.local ||
  !values.corpus ||
  !values.connection ||
  !values['database-host']
)
  throw Error(
    'Use exactly one of --production or --local, with --corpus DIR --connection PRIVATE_FILE --database-host EXPECTED_HOST --corpus-hash HASH [--run].',
  );
const root = resolve(values.corpus);
const catalog = posterTasteCatalogSchema.parse(
  JSON.parse(await readFile(join(root, 'catalog.json'), 'utf8')),
);
if (values.production && values['corpus-hash'] !== catalog.corpusHash)
  throw Error('Production requires the exact approved --corpus-hash.');
const environment = values.production ? 'production' : 'local';
const bucket = values.production ? 'irsal-studio-files' : 'site-creator-r2';
// Vite appends v3 to persistState.path; getPlatformProxy uses its path as-is.
// --state-path is the same base directory as Vite's IRSAL_STATE_PATH.
const persistencePath = values.local
  ? resolve(values['state-path'], 'v3')
  : undefined;
let connection = (await readFile(resolve(values.connection), 'utf8')).trim();
try {
  connection = JSON.parse(connection);
} catch {
  /* plain connection string */
}
if (
  typeof connection !== 'string' ||
  new URL(connection).hostname !== values['database-host']
)
  throw Error('Database host does not match the explicitly selected endpoint.');
const db = connectPostgres(connection);
const owner = await db
  .prepare('SELECT id FROM studio_users WHERE id=? AND enabled=1')
  .bind(catalog.ownerId)
  .first();
if (!owner) throw Error('The target account is not enabled.');
const prefix = `poster-taste/${encodeURIComponent(catalog.ownerId)}/${catalog.release}/`;
const objects = [];
for (const item of catalog.items) {
  const bytes = await readFile(join(root, 'assets', item.id + '.jpg'));
  if (
    bytes.byteLength > 2_000_000 ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes[2] !== 255
  )
    throw Error('Invalid or oversized corpus reference.');
  objects.push({
    key: prefix + item.id + '.jpg',
    bytes,
    contentType: 'image/jpeg',
  });
}
const bytes = Buffer.from(JSON.stringify(catalog));
if (catalog.overview) {
  const overview = await readFile(join(root, 'overview.png'));
  if (
    overview.length > 4_000_000 ||
    createHash('sha256').update(overview).digest('hex') !==
      catalog.overview.hash
  )
    throw Error('Overview hash or size is invalid.');
  objects.push({
    key: prefix + 'overview.png',
    bytes: overview,
    contentType: 'image/png',
  });
}
if (bytes.byteLength > 6_000_000) throw Error('Serving catalog is too large.');
const manifest = {
  key: prefix + 'catalog.json',
  bytes,
  contentType: 'application/json',
};
console.log(
  JSON.stringify({
    environment,
    bucket,
    ...(persistencePath ? { persistencePath } : {}),
    ownerId: catalog.ownerId,
    release: catalog.release,
    references: objects.length,
    bytes: objects.reduce(
      (sum, o) => sum + o.bytes.byteLength,
      bytes.byteLength,
    ),
    run: values.run,
  }),
);
if (!values.run) process.exit(0);
const scratch = join(root, 'install-' + environment);
await mkdir(scratch, { recursive: true });
const configPath = join(scratch, 'wrangler.json');
await writeFile(
  configPath,
  JSON.stringify({
    name: 'irsal-taste-import',
    compatibility_date: '2026-05-15',
    r2_buckets: [
      { binding: 'FILES', bucket_name: bucket, remote: values.production },
    ],
  }),
);
process.env.WRANGLER_WRITE_LOGS = 'false';
process.env.WRANGLER_SEND_METRICS = 'false';
const { getPlatformProxy } = await import('wrangler');
const platform = await getPlatformProxy({
  configPath,
  persist: persistencePath ? { path: persistencePath } : false,
  remoteBindings: values.production,
});
let written = 0,
  existing = 0;
async function put(object) {
  const contentHash = createHash('sha256').update(object.bytes).digest('hex');
  const row = await db
    .prepare('SELECT owner_id,state FROM stored_assets WHERE key=?')
    .bind(object.key)
    .first();
  if (row && row.owner_id !== catalog.ownerId)
    throw Error('Object is registered to another account.');
  const current = await platform.env.FILES.head(object.key);
  if (current) {
    if (
      current.customMetadata?.ownerId !== catalog.ownerId ||
      current.customMetadata?.contentHash !== contentHash
    )
      throw Error(
        'An immutable release object already exists with different content. Use a new release.',
      );
    if (row?.state === 'ready') {
      existing++;
      return;
    }
  }
  // A local registry can survive missing/misplaced emulator files. Restore
  // only the same owner's same-sized object; production remains immutable.
  const registered = await db
    .prepare(`INSERT INTO stored_assets(key,owner_id,bytes,state,lease_until)
 VALUES(?,?,?,'pending',now()+interval '1 hour')
 ON CONFLICT(key) DO UPDATE SET state='pending',lease_until=now()+interval '1 hour'
 WHERE stored_assets.owner_id=EXCLUDED.owner_id
 AND stored_assets.bytes=EXCLUDED.bytes
 AND (stored_assets.state='pending' OR ?) RETURNING key`)
    .bind(object.key, catalog.ownerId, object.bytes.byteLength, values.local)
    .first();
  if (!registered) throw Error('The corpus object is not writable.');
  await platform.env.FILES.put(object.key, object.bytes, {
    httpMetadata: {
      contentType: object.contentType,
      cacheControl: 'private, no-store',
    },
    customMetadata: {
      ownerId: catalog.ownerId,
      contentHash,
      corpusHash: catalog.corpusHash,
    },
  });
  const verified = await platform.env.FILES.head(object.key);
  if (
    verified?.size !== object.bytes.byteLength ||
    verified?.customMetadata?.contentHash !== contentHash
  )
    throw Error('R2 verification failed.');
  const ready = await db
    .prepare(`UPDATE stored_assets SET state='ready',lease_until=now()
 WHERE key=? AND owner_id=? AND EXISTS(SELECT 1 FROM studio_users WHERE id=? AND enabled=1) RETURNING key`)
    .bind(object.key, catalog.ownerId, catalog.ownerId)
    .first();
  if (!ready)
    throw Error(
      'The account closed during import; registered objects remain discoverable for cleanup.',
    );
  written++;
}
try {
  const queue = [...objects];
  let stopped = false;
  const results = await Promise.allSettled(
    Array.from({ length: 4 }, async () => {
      while (queue.length && !stopped) {
        try {
          await put(queue.shift());
          if ((written + existing) % 25 === 0)
            console.log(
              `References verified: ${written + existing}/${objects.length}`,
            );
        } catch (error) {
          stopped = true;
          throw error;
        }
      }
    }),
  );
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
  // Catalog last: an incomplete upload can never activate a partial library.
  await put(manifest);
  const record = {
    environment,
    bucket,
    ...(persistencePath ? { persistencePath } : {}),
    ownerId: catalog.ownerId,
    release: catalog.release,
    corpusHash: catalog.corpusHash,
    written,
    existing,
    installedAt: new Date().toISOString(),
  };
  await writeFile(
    join(scratch, 'receipt.json'),
    JSON.stringify(record, null, 2),
  );
  console.log(JSON.stringify(record));
} finally {
  await platform.dispose();
}
