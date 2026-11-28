import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure, readJson } from '@/lib/server';
import { inboxTemplates, startInboxConversation } from '@/lib/social-inbox';
export const GET = withAuth(async (request: Request) => {
  try {
    await rateLimit(`inbox-templates:${requestUser().id}`, 120, 3600);
    return Response.json(
      await inboxTemplates(
        z
          .string()
          .min(1)
          .max(100)
          .parse(new URL(request.url).searchParams.get('account')),
      ),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return failure(e);
  }
});
export const POST = withAuth(async (request: Request) => {
  try {
    await rateLimit(`inbox-template-send:${requestUser().id}`, 60, 3600);
    return Response.json(
      await startInboxConversation(await readJson(request)),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return failure(e);
  }
});
