// Provider transport only. The real session middleware and D1 policy run in tests.
export const providerState = {
  user: null,
  factors: [],
};
export class AuthenticationException extends Error {}
export class WorkOS {
  userManagement = {
    loadSealedSession: () => ({
      authenticate: async () => ({
        authenticated: false,
        reason: 'invalid_jwt',
      }),
      refresh: async () => ({
        authenticated: true,
        session: { user: providerState.user },
        sessionId: 'renewed-session',
        sealedSession: 'automatic-renewal',
      }),
    }),
  };
  multiFactorAuth = {
    listUserAuthFactors: async () => ({ data: providerState.factors }),
  };
}
