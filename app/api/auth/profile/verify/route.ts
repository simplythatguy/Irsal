import { z } from 'zod';
import {
  rateLimit,
  resolveUser,
  sessionCookie,
  sessionOptions,
  withAuth,
  workos,
} from '@/lib/auth';
import {
  AUTH_STATES,
  clearAuthState,
  mfaStateSchema,
  readAuthState,
  setAuthState,
} from '@/lib/auth-state';
import { accountFailure, codeSchema, pendingMfa } from '@/lib/account-security';
import { requestUser } from '@/lib/request-user';
import { ApiError, readJson } from '@/lib/server';

export const POST = withAuth(async (request: Request) => {
  try {
    const input = z
      .discriminatedUnion('action', [
        z.object({ action: z.literal('send') }).strict(),
        z.object({ action: z.literal('cancel') }).strict(),
        z.object({ action: z.literal('email'), code: codeSchema }).strict(),
        z.object({ action: z.literal('mfa'), code: codeSchema }).strict(),
      ])
      .parse(await readJson(request));
    const user = requestUser();
    if (input.action === 'cancel') {
      const response = Response.json({ cancelled: true });
      for (const name of [
        AUTH_STATES.verified,
        AUTH_STATES.verification,
        AUTH_STATES.email,
      ])
        clearAuthState(response, request, name);
      return response;
    }
    if (input.action === 'send') {
      await rateLimit(`account-send:${user.id}`, 3, 600);
      await workos().userManagement.createMagicAuth({ email: user.email });
      return Response.json({ sent: true });
    }
    await rateLimit(`account-verify:${user.id}`, 10, 600);
    const factorsBefore = await workos().multiFactorAuth.listUserAuthFactors({
      userId: user.workosId,
    });
    let result;
    if (input.action === 'mfa') {
      const state = await readAuthState(
        request,
        AUTH_STATES.verification,
        mfaStateSchema,
      );
      if (
        !state ||
        state.userId !== user.id ||
        state.workosId !== user.workosId
      )
        throw new ApiError('Verify your identity again to continue.', 400);
      result = await workos().userManagement.authenticateWithTotp({
        code: input.code,
        authenticationChallengeId: state.challengeId,
        pendingAuthenticationToken: state.pendingToken,
        session: sessionOptions(),
      });
    } else {
      try {
        result = await workos().userManagement.authenticateWithMagicAuth({
          email: user.email,
          code: input.code,
          session: sessionOptions(),
        });
      } catch (error) {
        const pending = await pendingMfa(error);
        if (!pending) throw error;
        if (pending.userId !== user.id || pending.workosId !== user.workosId)
          throw new ApiError('Account verification failed.', 400);
        const response = Response.json({ mfaRequired: true });
        await setAuthState(
          response,
          request,
          AUTH_STATES.verification,
          pending,
        );
        return response;
      }
    }
    const verified = await resolveUser(result.user);
    if (
      verified.id !== user.id ||
      verified.workosId !== user.workosId ||
      !result.sealedSession
    )
      throw new ApiError('Account verification failed.', 400);
    const response = Response.json(
      { verified: true },
      {
        headers: { 'Set-Cookie': sessionCookie(result.sealedSession, request) },
      },
    );
    const factors = await workos().multiFactorAuth.listUserAuthFactors({
      userId: user.workosId,
    });
    if (
      JSON.stringify(factorsBefore.data.map((f) => f.id).sort()) !==
      JSON.stringify(factors.data.map((f) => f.id).sort())
    )
      throw new ApiError(
        'Your security settings changed. Verify your identity again.',
        400,
      );
    await setAuthState(response, request, AUTH_STATES.verified, {
      userId: user.id,
      workosId: user.workosId,
      email: user.email,
      factorIds: factors.data.map((f) => f.id),
    });
    clearAuthState(response, request, AUTH_STATES.verification);
    return response;
  } catch (error) {
    return accountFailure(error);
  }
});
