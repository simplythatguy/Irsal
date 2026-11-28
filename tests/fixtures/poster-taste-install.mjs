import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { testDatabase } from './postgres.mjs';
import { getPlatformProxy as realPlatformProxy } from 'wrangler';

// The installer uses an isolated real PostgreSQL schema and real local R2.
// Only the connection factory is replaced; never contact a working database.
const { pg, db } = await testDatabase();
const corpus = process.env.IRSAL_INSTALL_TEST_CORPUS;
const catalog = JSON.parse(
  await readFile(join(corpus, 'catalog.json'), 'utf8'),
);
for (const [name, bytes] of [
  ['catalog.json', Buffer.byteLength(JSON.stringify(catalog))],
  ...(await Promise.all(
    catalog.items.map(async (item) => [
      item.id + '.jpg',
      (await readFile(join(corpus, 'assets', item.id + '.jpg'))).length,
    ]),
  )),
]) {
  await pg.query(
    "INSERT INTO stored_assets(key,owner_id,bytes,state) VALUES($1,$2,$3,'ready')",
    [
      `poster-taste/owner/${catalog.release}/${name}`,
      process.env.IRSAL_INSTALL_TEST_REGISTRY_OWNER || 'owner',
      bytes,
    ],
  );
}

export const connectPostgres = () => db;
export async function getPlatformProxy(options) {
  const platform = await realPlatformProxy(options);
  return {
    ...platform,
    async dispose() {
      try {
        await platform.dispose();
      } finally {
        await pg.close();
        setImmediate(() => process.exit(0));
      }
    },
  };
}
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.endsWith('/scripts/install-poster-taste.mjs') &&
      ['../lib/postgres.ts', 'wrangler'].includes(specifier)
    ) {
      return { url: import.meta.url, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
