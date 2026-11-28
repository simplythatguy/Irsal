export const state = { db: null, env: {} };
export class ApiError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
export function database() { if (!state.db) throw Error('Set the isolated social database.'); return state.db; }
export function runtimeEnv() { return state.env; }
let offline = false;
export const devOffline = () => offline;
export function markDevOffline() { offline = true; }
