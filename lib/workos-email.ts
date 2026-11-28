import { z } from 'zod';
import { ApiError, runtimeEnv } from './server';
import { workos } from './auth';

// These documented WorkOS endpoints are newer than the installed SDK methods.
async function emailChange(
  userId: string,
  action: 'send' | 'confirm',
  body: unknown,
) {
  workos();
  const response = await fetch(
    `https://api.workos.com/user_management/users/${encodeURIComponent(userId)}/email_change/${action}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${runtimeEnv().WORKOS_API_KEY!}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );
  if (!response.ok)
    throw new ApiError(
      response.status === 409
        ? 'That email is already in use.'
        : response.status === 400 || response.status === 401
          ? 'That email or verification code could not be accepted. Please try again.'
          : 'The email change could not be completed. Please try again.',
      response.status < 500 ? 400 : 502,
    );
  return response.json() as Promise<unknown>;
}
export async function sendEmailChangeCode(userId: string, email: string) {
  await emailChange(userId, 'send', { new_email: email });
}
export async function confirmEmailChange(userId: string, code: string) {
  const result = z
    .object({
      user: z.object({
        id: z.string(),
        email: z.email(),
        email_verified: z.boolean(),
      }),
    })
    .parse(await emailChange(userId, 'confirm', { code }));
  return {
    id: result.user.id,
    email: result.user.email,
    emailVerified: result.user.email_verified,
  };
}
