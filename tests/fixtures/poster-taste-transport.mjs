export const state = {
  env: {},
  ownerId: 'owner-a',
  registry: new Map(),
  objects: new Map(),
  calls: [],
  directionErrors: [],
};
export const runtimeEnv = () => ({
  ...state.env,
  FILES: {
    async get(key) {
      state.calls.push({ stage: 'read', key });
      return state.objects.get(key) ?? null;
    },
  },
});
export const requestUser = () => ({ id: state.ownerId });
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
export const database = () => ({
  prepare() {
    return {
      bind(key, ownerId) {
        return {
          async first() {
            state.calls.push({ stage: 'ownership', key, ownerId });
            return state.registry.get(key) === ownerId ? { key } : null;
          },
        };
      },
    };
  },
});
export async function commissionPosterDirection(input, config) {
  state.calls.push({
    stage: 'direction',
    input,
    model: config.model,
    timeoutMs: config.timeoutMs,
  });
  if (state.directionErrors.length) throw state.directionErrors.shift();
  return {
    version: 'test-direction',
    direction: { concept: 'A specific concept' },
    diagnostic: { model: config.model },
  };
}
export const posterArtDirectionPrompt = () => '\nTEST COMMISSION';
export const devOffline = () => false;
