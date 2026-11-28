export const state = {
  db: null,
  queue: null,
};

export const withAuth = (handler) => handler;
export const readJson = (request) => request.json();

export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function database() {
  if (!state.db) throw new Error('Set the generation job test database.');
  return state.db;
}

export function runtimeEnv() {
  return { GENERATION_QUEUE: state.queue };
}

export function failure(error) {
  return Response.json(
    { error: error instanceof Error ? error.message : 'Unexpected error' },
    { status: error?.status ?? 500 },
  );
}
export const devOffline = () => false;
