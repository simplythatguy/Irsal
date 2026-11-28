import { z } from 'zod';
import { rateLimit, sessionCookie, withAuth, workos } from '@/lib/auth';
import { normalizeEmail } from '@/lib/auth-policy';
import {
  AUTH_STATES,
  clearAccountStates,
  emailStateSchema,
  readAuthState,
  setAuthState,
} from '@/lib/auth-state';
import {
  assertEmailAvailable,
  transferVerifiedEmail,
} from '@/lib/account-access';
import {
  accountFailure,
  codeSchema,
  requireAccountVerification,
} from '@/lib/account-security';
import { requestUser } from '@/lib/request-user';
import { ApiError, readJson } from '@/lib/server';
import { confirmEmailChange, sendEmailChangeCode } from '@/lib/workos-email';

export const POST = withAuth(async (request: Request) => {
  try {
    const input = z
      .discriminatedUnion('action', [
        z
          .object({
            action: z.literal('start'),
            email: z.string().trim().pipe(z.email().max(254)),
          })
          .strict(),
        z.object({ action: z.literal('confirm'), code: codeSchema }).strict(),
      ])
      .parse(await readJson(request));
    const user = requestUser();
    await requireAccountVerification(request);
    await rateLimit(`email-change:${user.id}`, 10, 600);
    if (input.action === 'start') {
      const email = normalizeEmail(input.email);
      if (email === user.email)
        throw new ApiError('Enter your new email address.', 400);
      await assertEmailAvailable(email, user);
      await rateLimit(`email-change-send:${user.id}`, 3, 600);
      await sendEmailChangeCode(user.workosId, email);
      const response = Response.json({ sent: true, email });
      await setAuthState(response, request, AUTH_STATES.email, {
        userId: user.id,
        workosId: user.workosId,
        newEmail: email,
      });
      return response;
    }
    const state = await readAuthState(
      request,
      AUTH_STATES.email,
      emailStateSchema,
    );
    if (!state || state.userId !== user.id || state.workosId !== user.workosId)
      throw new ApiError('Start the email change again.', 400);
    // Resume safely if WorkOS confirmed the code but the previous D1 write failed.
    let verified: { id: string; email: string; emailVerified: boolean } =
      await workos().userManagement.getUser(user.workosId);
    if (
      !verified.emailVerified ||
      normalizeEmail(verified.email) !== state.newEmail
    )
      verified = await confirmEmailChange(user.workosId, input.code);
    await transferVerifiedEmail(user, verified, state.newEmail);
    // The canonical email change already denies sessions with the former email.
    // Revoke every provider session too; a provider outage must not turn a
    // completed email transfer into a misleading failure or keep this cookie.
    try {
      const sessions = await (
        await workos().userManagement.listSessions(user.workosId)
      ).autoPagination();
      await Promise.allSettled(
        sessions.map((session) =>
          workos().userManagement.revokeSession({ sessionId: session.id }),
        ),
      );
    } catch {
      // Old-email sessions still fail resolveUser against the current D1 row.
    }
    const response = Response.json(
      { emailChanged: true },
      { headers: { 'Set-Cookie': sessionCookie('', request) } },
    );
    clearAccountStates(response, request);
    return response;
  } catch (error) {
    return accountFailure(error);
  }
});
