import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import {
  listSocialAccounts,
  connectSocialAccount,
  disconnectSocialAccount,
} from '@/lib/social';
import { socialPlatformSchema } from '@/lib/social-contract';
import { socialConnectReturnToSchema } from '@/lib/social-connect-return';
import { failure, readJson } from '@/lib/server';
import { z } from 'zod';

export const GET = withAuth(async (request) => {
  try {
    const refresh = new URL(request.url).searchParams.get('refresh') === '1';
    if (refresh)
      await rateLimit(`social-refresh:${requestUser().id}`, 60, 3600);
    return Response.json(await listSocialAccounts(refresh));
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request) => {
  try {
    await rateLimit(`social-connect:${requestUser().id}`, 30, 3600);
    const input = z
      .object({
        platform: socialPlatformSchema,
        requestId: z.uuid(),
        profileId: z.string().max(150).optional(),
        returnTo: socialConnectReturnToSchema,
      })
      .strict()
      .parse(await readJson(request));
    return Response.json(
      await connectSocialAccount(input, new URL(request.url).origin),
    );
  } catch (error) {
    return failure(error);
  }
});
export const DELETE = withAuth(async (request) => {
  try {
    const input = z
      .object({ profileId: z.string().min(1).max(150), requestId: z.uuid() })
      .strict()
      .parse(await readJson(request));
    await disconnectSocialAccount(input.profileId, input.requestId);
    return Response.json({ disconnected: true });
  } catch (error) {
    return failure(error);
  }
});
