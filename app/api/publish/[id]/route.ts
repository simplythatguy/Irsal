import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure, readJson } from '@/lib/server';
import {
  actOnSocialDelivery,
  readSocialDelivery,
} from '@/lib/social-publishing';
export const GET = withAuth(
  async (_request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      const id = z.uuid().parse((await context.params).id);
      return Response.json({ delivery: await readSocialDelivery(id) });
    } catch (error) {
      return failure(error);
    }
  },
);
export const POST = withAuth(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      await rateLimit(`social-action:${requestUser().id}`, 120, 3600);
      const { action, requestId } = z
        .object({
          action: z.enum([
            'cancel',
            'retry',
            'refresh',
            'delete',
            'hide',
            'dismiss',
            'mark-deleted',
          ]),
          requestId: z.uuid(),
        })
        .strict()
        .parse(await readJson(request));
      const id = z.uuid().parse((await context.params).id);
      return Response.json({
        delivery: await actOnSocialDelivery(id, action, requestId),
      });
    } catch (error) {
      return failure(error);
    }
  },
);
