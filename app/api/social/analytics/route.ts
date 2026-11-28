import { withAuth } from '@/lib/auth';
import { ApiError, failure } from '@/lib/server';
import { socialAnalytics } from '@/lib/social-publishing';
import { socialPlatformSchema } from '@/lib/social-contract';
import { z } from 'zod';
export const GET = withAuth(async (request: Request) => {
  try {
    const q = new URL(request.url).searchParams;
    const to = q.get('to') ?? new Date(Date.now() + 86400000).toISOString();
    const from =
      q.get('from') ?? new Date(Date.now() - 30 * 86400000).toISOString();
    if (
      !Number.isFinite(Date.parse(from)) ||
      !Number.isFinite(Date.parse(to)) ||
      Date.parse(to) <= Date.parse(from) ||
      Date.parse(to) - Date.parse(from) > 366 * 86400000
    )
      throw new ApiError('Choose a date range of up to one year.');
    const platform = q.get('platform')
      ? socialPlatformSchema.parse(q.get('platform'))
      : undefined;
    const format = q.get('format')
      ? z.enum(['post', 'story', 'reel']).parse(q.get('format'))
      : undefined;
    return Response.json(
      await socialAnalytics(
        from,
        to,
        platform,
        q.get('cursor') ?? undefined,
        format,
        {
          eventId: z
            .uuid()
            .optional()
            .parse(q.get('event') ?? undefined),
          accountId: z
            .string()
            .min(1)
            .max(200)
            .optional()
            .parse(q.get('account') ?? undefined),
          search: z
            .string()
            .trim()
            .max(200)
            .optional()
            .parse(q.get('search') ?? undefined),
        },
      ),
    );
  } catch (error) {
    return failure(error);
  }
});
