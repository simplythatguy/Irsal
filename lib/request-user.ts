import { AsyncLocalStorage } from 'node:async_hooks';
import type { StudioUser } from './auth-policy';

const users = new AsyncLocalStorage<StudioUser>();

export function runAsUser<T>(user: StudioUser, callback: () => T): T {
  return users.run(user, callback);
}

export function requestUser(): StudioUser {
  const user = users.getStore();
  if (!user) throw new Error('An authenticated request context is required.');
  return user;
}

export function hasRequestUser() {
  return !!users.getStore();
}
