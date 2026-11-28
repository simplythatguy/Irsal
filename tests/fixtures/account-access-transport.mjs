import { DatabaseSync } from 'node:sqlite';
export const accountDb = new DatabaseSync(':memory:');
export const accountEnv = {};
export const runtimeEnv = () => accountEnv;
export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
export const checkOrigin = () => {};
export const failure = (error) =>
  Response.json({ error: error.message }, { status: error.status ?? 500 });
export function database() {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          const statement = accountDb.prepare(sql);
          return {
            first: async () => statement.get(...values) ?? null,
            run: async () => ({
              meta: { changes: statement.run(...values).changes },
            }),
          };
        },
      };
    },
  };
}
export const devOffline = () => false;
