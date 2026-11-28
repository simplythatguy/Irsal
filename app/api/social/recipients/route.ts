import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure } from '@/lib/server';
import { shareRecipients } from '@/lib/zernio-whatsapp-share';
export const GET = withAuth(async (request: Request) => {
  try {
    await rateLimit(`share-recipients:${requestUser().id}`, 120, 3600);
    const q = new URL(request.url).searchParams;
    return Response.json(
      await shareRecipients(
        z.string().min(1).max(100).parse(q.get('account')),
        z
          .string()
          .max(2000)
          .optional()
          .parse(q.get('cursor') || undefined),
      ),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
