import { rateLimit, sessionCookie, withAuth } from '@/lib/auth';
import {
  accountFailure,
  requireAccountVerification,
} from '@/lib/account-security';
import { clearAccountStates } from '@/lib/auth-state';
import { accountDeletionSchema } from '@/lib/account-deletion-policy';
import { queueAccountDeletion } from '@/lib/account-deletion';
import { requestUser } from '@/lib/request-user';
import { ApiError, database, readJson } from '@/lib/server';

export const DELETE = withAuth(async (request: Request) => {
  try {
    const input = accountDeletionSchema.parse(await readJson(request));
    await rateLimit(`account-delete:${requestUser().id}`, 5, 600);
    await requireAccountVerification(request);
    if (!(await queueAccountDeletion(database(), requestUser(), input)))
      throw new ApiError(
        'Your account changed. Sign in again before continuing.',
        409,
      );
    const response = Response.json(
      { closed: true, deletionPending: true },
      { status: 202 },
    );
    clearAccountStates(response, request);
    response.headers.append('Set-Cookie', sessionCookie('', request));
    return response;
  } catch (error) {
    return accountFailure(error);
  }
});
