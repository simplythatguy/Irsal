import { AuthenticationException } from '@workos-inc/node';
import { z } from 'zod';
import { resolveUser, sessionCookie, workos } from './auth';
import { ApiError, failure } from './server';
import { requestUser } from './request-user';
import {
  verifiedAccountStateSchema,
  AUTH_STATES,
  readAuthState,
  setAuthState,
  clearAccountStates,
} from './auth-state';
import { loginRedirect } from './oauth';

export const codeSchema = z.string().regex(/^\d{6}$/);
export async function pendingMfa(error: unknown) {
  if (
    !(error instanceof AuthenticationException) ||
    error.code !== 'mfa_challenge' ||
    !error.pendingAuthenticationToken
  )
    return null;
  const raw = z
    .object({ id: z.string(), email: z.email(), email_verified: z.boolean() })
    .parse(error.rawData.user);
  const user = await resolveUser({
    id: raw.id,
    email: raw.email,
    emailVerified: raw.email_verified,
  });
  const factors = await workos().multiFactorAuth.listUserAuthFactors({
    userId: user.workosId,
  });
  const factor = factors.data.find((item) => item.type === 'totp');
  if (!factor)
    throw new ApiError(
      'Your authenticator is unavailable. Please contact team@irsal.ai.',
      401,
    );
  const challenge = await workos().multiFactorAuth.challengeFactor({
    authenticationFactorId: factor.id,
  });
  return {
    userId: user.id,
    workosId: user.workosId,
    email: user.email,
    pendingToken: error.pendingAuthenticationToken,
    challengeId: challenge.id,
  };
}
export async function mfaSignInResponse(
  error: unknown,
  request: Request,
  redirect = false,
) {
  const state = await pendingMfa(error);
  if (!state) return null;
  const response = redirect
    ? loginRedirect(request)
    : Response.json({ mfaRequired: true });
  clearAccountStates(response, request);
  response.headers.append('Set-Cookie', sessionCookie('', request));
  await setAuthState(response, request, AUTH_STATES.signIn, state);
  return response;
}
export async function requireAccountVerification(request: Request) {
  const proof = await readAuthState(
    request,
    AUTH_STATES.verified,
    verifiedAccountStateSchema,
  );
  const user = requestUser();
  if (
    !proof ||
    proof.userId !== user.id ||
    proof.workosId !== user.workosId ||
    proof.email !== user.email
  )
    throw new ApiError('Verify your identity again to continue.', 401);
  const factors = await workos().multiFactorAuth.listUserAuthFactors({
    userId: user.workosId,
  });
  if (
    JSON.stringify(factors.data.map((f) => f.id).sort()) !==
    JSON.stringify([...proof.factorIds].sort())
  )
    throw new ApiError(
      'Your security settings changed. Verify your identity again.',
      401,
    );
}
export function accountFailure(error: unknown) {
  if (error instanceof ApiError || error instanceof z.ZodError)
    return failure(error);
  const status = (error as { status?: number })?.status;
  return failure(
    new ApiError(
      status === 400 || status === 401
        ? 'That code is invalid or has expired. Please try again.'
        : status === 409
          ? 'That email is already in use.'
          : 'Your account could not be updated. Please try again.',
      status === 400 || status === 401 ? 400 : status === 409 ? 409 : 502,
    ),
  );
}
