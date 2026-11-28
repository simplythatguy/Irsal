import { ZodError } from 'zod';
import { requestUser } from '../../lib/request-user.ts';
import {
  ApiError,
  checkOrigin,
  readRequestJson,
} from '../../lib/http-security.ts';
export { ApiError };
export const state = { db: null, env: {}, limits: [] };
export const database = () => state.db;
export const runtimeEnv = () => state.env;
export const readJson = readRequestJson;
export const rateLimit = async (...args) => {
  state.limits.push(args);
};
export const failure = (error) =>
  Response.json(
    { error: error.message },
    { status: error.status ?? (error instanceof ZodError ? 400 : 500) },
  );
// Authentication transport is mocked. Production withAuth itself is covered by auth/security suites.
export const withAuth = (handler) => async (request) => {
  try {
    try {
      requestUser();
    } catch {
      throw new ApiError('Sign in', 401);
    }
    if (request.method !== 'GET') checkOrigin(request);
    const response = await handler(request);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch (error) {
    return failure(error);
  }
};
export const devOffline = () => false;
