import { sealData, unsealData } from 'iron-session';
import { z } from 'zod';
import { cookieValue, workos } from './auth';
import { runtimeEnv } from './server';

export const AUTH_STATES = {
  signIn: 'irsal-mfa-sign-in',
  verification: 'irsal-account-verification',
  verified: 'irsal-verified-account',
  enrollment: 'irsal-mfa-enrollment',
  email: 'irsal-email-change',
} as const;
export const accountStateSchema = z.object({
  userId: z.string(),
  workosId: z.string(),
});
export const mfaStateSchema = accountStateSchema.extend({
  email: z.email(),
  pendingToken: z.string(),
  challengeId: z.string(),
});
export const verifiedAccountStateSchema = accountStateSchema.extend({
  email: z.email(),
  factorIds: z.array(z.string()),
});
export const enrollmentStateSchema = accountStateSchema.extend({
  factorId: z.string(),
  challengeId: z.string(),
});
export const emailStateSchema = accountStateSchema.extend({
  newEmail: z.email(),
});

export function stateCookie(name: string, value: string, request: Request) {
  return `${name}=${encodeURIComponent(value)}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=${value ? 600 : 0}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
}
export async function setAuthState(
  response: Response,
  request: Request,
  name: string,
  state: unknown,
) {
  workos();
  const sealed = await sealData(
    { purpose: name, state },
    { password: runtimeEnv().WORKOS_COOKIE_PASSWORD!, ttl: 600 },
  );
  response.headers.append('Set-Cookie', stateCookie(name, sealed, request));
  response.headers.set('Cache-Control', 'private, no-store');
}
export async function readAuthState<T extends z.ZodType>(
  request: Request,
  name: string,
  schema: T,
): Promise<z.infer<T> | null> {
  const value = cookieValue(request.headers, name);
  if (!value) return null;
  workos();
  try {
    const envelope = await unsealData<{ purpose?: string; state?: unknown }>(
      value,
      { password: runtimeEnv().WORKOS_COOKIE_PASSWORD!, ttl: 600 },
    );
    if (envelope.purpose !== name) return null;
    const parsed = schema.safeParse(envelope.state);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
export function clearAuthState(
  response: Response,
  request: Request,
  name: string,
) {
  response.headers.append('Set-Cookie', stateCookie(name, '', request));
}
export function clearAccountStates(response: Response, request: Request) {
  for (const name of Object.values(AUTH_STATES))
    clearAuthState(response, request, name);
}
