import { requestUser } from '../../lib/request-user.ts';
import { ZodError } from 'zod';
export const state = { db: null, files: new Map(), env: {}, rateKeys: [] };
export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export const database = () => state.db;
export const runtimeEnv = () => ({
  ...state.env,
  FILES: { head: async (key) => state.files.get(key) ?? null },
});
export const rateLimit = async (key) => {
  state.rateKeys.push(key);
};
export const failure = (error) =>
  Response.json(
    { error: error.message },
    { status: error.status ?? (error instanceof ZodError ? 400 : 500) },
  );
export const withAuth =
  (handler) =>
  async (...args) => {
    try {
      requestUser();
      return await handler(...args);
    } catch {
      return Response.json({ error: 'Sign in' }, { status: 401 });
    }
  };
export async function readJson(request) {
  const value = await request.json();
  const { validateOwnedAssets } = await import('../../lib/owned-assets.ts');
  await validateOwnedAssets(value);
  return value;
}
export const devOffline = () => false;
