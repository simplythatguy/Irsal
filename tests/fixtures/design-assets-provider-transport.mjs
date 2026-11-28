export const state = {
  env: {
    OPENAI_API_KEY: 'fixture-openai',
    RUNWARE_API_KEY: 'fixture-runware',
    IMAGE_PROVIDER: 'runware',
  },
  ownerId: 'fixture-owner',
  puts: [],
};
export const runtimeEnv = () => state.env;
export const requestUser = () => ({ id: state.ownerId });
export const requireReadyAssets = async () => {};
export const assertAssetOwner = () => {};
export const putOwnedAsset = async (...args) => {
  state.puts.push(args);
};
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
export const devOffline = () => false;
