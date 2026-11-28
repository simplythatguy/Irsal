import { ZodError } from 'zod';
import { requestUser } from '../../lib/request-user.ts';
import { ApiError, readRequestJson } from '../../lib/http-security.ts';
export { ApiError };
export const state = { db: null, files: new Map(), env: {} };
export const database = () => state.db;
export const runtimeEnv = () => ({
  ...state.env,
  FILES: { head: async (key) => state.files.get(key) ?? null },
});
export const withAuth =
  (handler) =>
  async (...args) => {
    try {
      requestUser();
    } catch {
      return Response.json({ error: 'Sign in' }, { status: 401 });
    }
    return handler(...args);
  };
export const failure = (error) =>
  Response.json(
    { error: error.message },
    { status: error.status ?? (error instanceof ZodError ? 400 : 500) },
  );
export async function readJson(request) {
  const input = await readRequestJson(request);
  const { validateOwnedAssets } = await import('../../lib/owned-assets.ts');
  await validateOwnedAssets(input);
  return input;
}
export const devOffline = () => false;
