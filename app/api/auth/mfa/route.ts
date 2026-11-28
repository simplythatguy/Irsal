import { z } from 'zod';
import {
  rateLimit,
  resolveUser,
  sessionCookie,
  sessionOptions,
  workos,
} from '@/lib/auth';
import {
  AUTH_STATES,
  clearAccountStates,
  mfaStateSchema,
  readAuthState,
} from '@/lib/auth-state';
import { accountFailure, codeSchema } from '@/lib/account-security';
import { ApiError, readJson } from '@/lib/server';

export async function POST(request: Request) {
  try {
    const { code } = z
      .object({ code: codeSchema })
      .strict()
      .parse(await readJson(request));
    const state = await readAuthState(
      request,
      AUTH_STATES.signIn,
      mfaStateSchema,
    );
    if (!state) throw new ApiError('Please start sign-in again.', 401);
    await rateLimit(`mfa:${state.workosId}`, 10, 600);
    await rateLimit(
      `mfa-ip:${request.headers.get('cf-connecting-ip') ?? 'local'}`,
      20,
      600,
    );
    const result = await workos().userManagement.authenticateWithTotp({
      code,
      authenticationChallengeId: state.challengeId,
      pendingAuthenticationToken: state.pendingToken,
      session: sessionOptions(),
    });
    const user = await resolveUser(result.user);
    if (
      user.id !== state.userId ||
      user.workosId !== state.workosId ||
      !result.sealedSession
    )
      throw new ApiError('Please start sign-in again.', 401);
    const response = Response.json(
      { user },
      {
        headers: {
          'Cache-Control': 'no-store',
          'Set-Cookie': sessionCookie(result.sealedSession, request),
        },
      },
    );
    clearAccountStates(response, request);
    return response;
  } catch (error) {
    return accountFailure(error);
  }
}
