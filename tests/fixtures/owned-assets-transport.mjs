import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export { ApiError } from '../../lib/http-security.ts';

export const state = {
  registry: async () => ({ results: [] }),
  head: async () => null,
};

export const database = () => ({
  prepare: (sql) => ({
    bind: (ids, ownerId) => ({
      all: () => state.registry({ sql, ids, ownerId }),
    }),
  }),
});

export const runtimeEnv = () => ({
  FILES: { head: (id) => state.head(id) },
});

export function installOwnedAssetTransport() {
  registerHooks({
    resolve(specifier, context, next) {
      const url =
        specifier.startsWith('.') && context.parentURL?.startsWith('file:')
          ? new URL(specifier, context.parentURL)
          : null;
      if (url) {
        if (!extname(url.pathname)) url.pathname += '.ts';
        if (
          url.pathname.endsWith('/lib/server.ts') &&
          context.parentURL?.endsWith('/lib/owned-assets.ts')
        )
          return { url: import.meta.url, shortCircuit: true };
        if (existsSync(fileURLToPath(url)))
          return { url: url.href, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
}
export const devOffline = () => false;
