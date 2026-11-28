import { z } from 'zod';
import { ACCESS_DENIED, normalizeEmail } from '@/lib/auth-policy';
import {
  isApprovedEmail,
  rateLimit,
  resolveUser,
  sessionCookie,
  sessionOptions,
  workos,
} from '@/lib/auth';
import { mfaSignInResponse } from '@/lib/account-security';
import { clearAccountStates } from '@/lib/auth-state';
import { ApiError, failure, readJson } from '@/lib/server';

export async function POST(request: Request) {
  try {
    const input = z
      .object({
        email: z.string().trim().pipe(z.email().max(254)),
        code: z.string().regex(/^\d{6}$/),
      })
      .parse(await readJson(request));
    const email = normalizeEmail(input.email);
    await rateLimit(
      `verify:ip:${request.headers.get('cf-connecting-ip') ?? 'local'}`,
      20,
      600,
    );
    if (!(await isApprovedEmail(email))) throw new ApiError(ACCESS_DENIED, 403);
    await rateLimit(`verify:email:${email}`, 10, 600);
    const result = await workos().userManagement.authenticateWithMagicAuth({
      email,
      code: input.code,
      session: sessionOptions(),
    });
    const user = await resolveUser(result.user);
    if (!result.sealedSession)
      throw new ApiError(
        'Sign-in could not be completed. Please try again.',
        502,
      );
    const response = Response.json(
      { user },
      {
        headers: {
          'Set-Cookie': sessionCookie(result.sealedSession, request),
          'Cache-Control': 'no-store',
        },
      },
    );
    clearAccountStates(response, request);
    return response;
  } catch (caughtError) {
    let error = caughtError;
    try {
      const mfa = await mfaSignInResponse(error, request);
      if (mfa) return mfa;
    } catch (mfaError) {
      error = mfaError;
    }
    if (error instanceof ApiError || error instanceof z.ZodError)
      return failure(error);
    const status = (error as { status?: number }).status;
    if (status === 400 || status === 401)
      return failure(
        new ApiError(
          'That code is invalid or has expired. Please try again.',
          401,
        ),
      );
    return failure(
      new ApiError(
        'Sign-in is temporarily unavailable. Please try again.',
        502,
      ),
    );
  }
}
