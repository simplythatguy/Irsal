import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure } from '@/lib/server';
import { zernioDestinationOptions } from '@/lib/zernio-destinations';
export const GET = withAuth(async (request: Request) => {
  try {
    await rateLimit(`social-options:${requestUser().id}`, 120, 3600);
    const q = new URL(request.url).searchParams;
    return Response.json(
      await zernioDestinationOptions(
        z.string().min(1).max(100).parse(q.get('account')),
        z.enum(['image', 'video']).parse(q.get('kind') ?? 'image'),
        z
          .string()
          .max(100)
          .optional()
          .parse(q.get('subreddit') ?? undefined),
      ),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return failure(e);
  }
});
