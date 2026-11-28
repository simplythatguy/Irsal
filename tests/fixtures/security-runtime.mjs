export const env = {
  WORKOS_API_KEY: 'test-only-key',
  WORKOS_CLIENT_ID: 'test-only-client',
  WORKOS_COOKIE_PASSWORD: 'test-only-password-at-least-32-characters',
  DATABASE_URL: 'test-only-database',
};
export const state = { db: null, identities: new Map(), calls: 0 };
export const connectPostgres = () => state.db;
export class AuthenticationException extends Error {}
export class WorkOS {
  userManagement = {
    loadSealedSession: ({ sessionData }) => ({
      authenticate: async () => {
        const user = state.identities.get(sessionData);
        return user
          ? { authenticated: true, user, sessionId: 'session-' + user.id }
          : { authenticated: false, reason: 'invalid_session_cookie' };
      },
      refresh: async () => {
        throw new Error('Unexpected refresh');
      },
    }),
    createMagicAuth: async () => {
      state.calls++;
    },
    authenticateWithMagicAuth: async () => {
      state.calls++;
      throw new Error('No real provider calls in tests');
    },
  };
}
