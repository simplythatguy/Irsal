import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure } from '@/lib/server';
import { accountInsights } from '@/lib/social-insights';
export const GET = withAuth(async (request: Request) => {
  try {
    await rateLimit(`social-insights:${requestUser().id}`, 60, 3600);
    const q = new URL(request.url).searchParams;
    const days = z.coerce
      .number()
      .int()
      .min(7)
      .max(90)
      .parse(q.get('days') ?? 30);
    const account = z
      .string()
      .max(100)
      .optional()
      .parse(q.get('account') ?? undefined);
    return Response.json(await accountInsights(account, days), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    return failure(e);
  }
});
