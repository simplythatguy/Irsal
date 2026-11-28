export const assetState = { db: null, files: null, user: { id: 'owner' } };
export const database = () => assetState.db;
export const runtimeEnv = () => ({ FILES: assetState.files });
export const requestUser = () => assetState.user;
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
export const devOffline = () => false;
