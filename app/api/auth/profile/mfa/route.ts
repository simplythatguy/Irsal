import { z } from 'zod';
import { rateLimit, withAuth, workos } from '@/lib/auth';
import {
  AUTH_STATES,
  clearAuthState,
  enrollmentStateSchema,
  readAuthState,
  setAuthState,
} from '@/lib/auth-state';
import {
  accountFailure,
  codeSchema,
  requireAccountVerification,
} from '@/lib/account-security';
import { requestUser } from '@/lib/request-user';
import { ApiError, readJson } from '@/lib/server';

export const POST = withAuth(async (request: Request) => {
  try {
    const input = z
      .discriminatedUnion('action', [
        z.object({ action: z.enum(['start', 'disable', 'cancel']) }).strict(),
        z.object({ action: z.literal('confirm'), code: codeSchema }).strict(),
      ])
      .parse(await readJson(request));
    const user = requestUser();
    await rateLimit(`account-mfa:${user.id}`, 20, 600);
    const state = await readAuthState(
      request,
      AUTH_STATES.enrollment,
      enrollmentStateSchema,
    );
    const ownsState =
      state?.userId === user.id && state.workosId === user.workosId;
    const factors = await workos().multiFactorAuth.listUserAuthFactors({
      userId: user.workosId,
    });
    if (input.action === 'cancel') {
      if (
        state &&
        ownsState &&
        !factors.data.some((f) => f.id === state.factorId)
      )
        await workos().multiFactorAuth.deleteFactor(state.factorId);
      const response = Response.json({ cancelled: true });
      clearAuthState(response, request, AUTH_STATES.enrollment);
      return response;
    }
    await requireAccountVerification(request);
    if (input.action === 'start') {
      if (factors.data.length)
        throw new ApiError(
          'Two-factor authentication is already enabled.',
          409,
        );
      if (state && ownsState)
        await workos().multiFactorAuth.deleteFactor(state.factorId);
      const enrollment = await workos().multiFactorAuth.createUserAuthFactor({
        userId: user.workosId,
        type: 'totp',
        totpIssuer: 'Irsal',
        totpUser: user.email,
      });
      const factor = enrollment.authenticationFactor;
      const response = Response.json({
        qrCode: factor.totp.qrCode,
        secret: factor.totp.secret,
      });
      await setAuthState(response, request, AUTH_STATES.enrollment, {
        userId: user.id,
        workosId: user.workosId,
        factorId: factor.id,
        challengeId: enrollment.authenticationChallenge.id,
      });
      return response;
    }
    if (input.action === 'confirm') {
      if (!state || !ownsState)
        throw new ApiError('Start authenticator setup again.', 400);
      const verification = await workos().multiFactorAuth.verifyChallenge({
        authenticationChallengeId: state.challengeId,
        code: input.code,
      });
      if (!verification.valid)
        throw new ApiError(
          'That authenticator code is incorrect. Try again.',
          400,
        );
      const response = Response.json({ mfaEnabled: true });
      clearAuthState(response, request, AUTH_STATES.enrollment);
      clearAuthState(response, request, AUTH_STATES.verified);
      return response;
    }
    for (const factor of factors.data)
      await workos().multiFactorAuth.deleteFactor(factor.id);
    const response = Response.json({ mfaEnabled: false });
    clearAuthState(response, request, AUTH_STATES.verified);
    return response;
  } catch (error) {
    return accountFailure(error);
  }
});
