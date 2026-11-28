import { z } from 'zod';
import { rateLimit, withAuth, workos } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { database, readJson } from '@/lib/server';
import { accountFailure } from '@/lib/account-security';

export const GET = withAuth(async () => {
  try {
    const identity = requestUser();
    const [user, factors, profile] = await Promise.all([
      workos().userManagement.getUser(identity.workosId),
      workos().multiFactorAuth.listUserAuthFactors({
        userId: identity.workosId,
      }),
      database()
        .prepare('SELECT avatar_key FROM studio_users WHERE id=?')
        .bind(identity.id)
        .first<{ avatar_key: string | null }>(),
    ]);
    return Response.json({
      firstName: user.firstName ?? '',
      email: identity.email,
      mfaEnabled: factors.data.some((f) => f.type === 'totp'),
      avatarUrl: profile?.avatar_key
        ? `/api/auth/profile/avatar?v=${profile.avatar_key.split('/').at(-1)}`
        : profile?.avatar_key === ''
          ? null
          : (user.profilePictureUrl ?? null),
    });
  } catch (error) {
    return accountFailure(error);
  }
});
export const PUT = withAuth(async (request: Request) => {
  try {
    const { firstName } = z
      .object({ firstName: z.string().trim().max(100) })
      .strict()
      .parse(await readJson(request));
    await rateLimit(`profile:${requestUser().id}`, 30, 600);
    await workos().userManagement.updateUser({
      userId: requestUser().workosId,
      firstName,
    });
    return Response.json({ firstName });
  } catch (error) {
    return accountFailure(error);
  }
});
