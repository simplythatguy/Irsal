import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure, readJson } from '@/lib/server';
import {
  listSocialComments,
  actOnSocialComment,
} from '@/lib/social-publishing';

export const GET = withAuth(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      await rateLimit(`social-comments:${requestUser().id}`, 240, 3600);
      const id = z.uuid().parse((await context.params).id);
      const page = z.coerce
        .number()
        .int()
        .min(1)
        .max(10000)
        .parse(new URL(request.url).searchParams.get('page') ?? 1);
      return Response.json(
        await listSocialComments(
          id,
          page,
          z
            .string()
            .max(16000)
            .optional()
            .parse(
              new URL(request.url).searchParams.get('cursor') ?? undefined,
            ),
        ),
        {
          headers: { 'Cache-Control': 'private, no-store' },
        },
      );
    } catch (error) {
      return failure(error);
    }
  },
);

export const POST = withAuth(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      await rateLimit(`comment-write:${requestUser().id}`, 120, 3600);
      return Response.json(
        await actOnSocialComment(
          z.uuid().parse((await context.params).id),
          await readJson(request),
        ),
      );
    } catch (e) {
      return failure(e);
    }
  },
);
