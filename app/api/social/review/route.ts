import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure, readJson } from '@/lib/server';
import { publishRequestSchema } from '@/lib/social-contract';
import { reviewPublishing } from '@/lib/social-publishing';

/** No receipts, queue messages, provider posts, or provider messages are created. */
export const POST = withAuth(async (request: Request) => {
  try {
    await rateLimit(`share-review:${requestUser().id}`, 60, 3600);
    const input = publishRequestSchema.parse(await readJson(request));
    return Response.json(
      await reviewPublishing(input, new URL(request.url).origin),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
