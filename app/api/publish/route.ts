import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure, readJson } from '@/lib/server';
import {
  enqueuePublishing,
  listSocialDeliveries,
  readSocialBatch,
} from '@/lib/social-publishing';
import { publishRequestSchema } from '@/lib/social-contract';
export const POST = withAuth(async (request: Request) => {
  try {
    await rateLimit(`publish:${requestUser().id}`, 40, 3600);
    const input = publishRequestSchema.parse(await readJson(request));
    return Response.json(
      await enqueuePublishing(input, new URL(request.url).origin),
      { status: 202 },
    );
  } catch (error) {
    return failure(error);
  }
});
export const GET = withAuth(async (request: Request) => {
  try {
    const q = new URL(request.url).searchParams;
    if (q.get('batch'))
      return Response.json(
        await readSocialBatch(z.uuid().parse(q.get('batch'))),
      );
    return Response.json(
      await listSocialDeliveries({
        filter: q.get('filter')
          ? z
              .enum(['all', 'attention', 'scheduled', 'published', 'deleted'])
              .parse(q.get('filter'))
          : undefined,
        fromDate: q.get('fromDate') ?? undefined,
        toDate: q.get('toDate') ?? undefined,
        designId: q.get('design') ? z.uuid().parse(q.get('design')) : undefined,
        cursor: q.get('cursor') ?? undefined,
        limit: q.get('limit')
          ? z.coerce.number().int().min(1).max(100).parse(q.get('limit'))
          : undefined,
        trackedIds: q.get('tracked')
          ? z.array(z.uuid()).max(200).parse(q.get('tracked')!.split(','))
          : undefined,
      }),
    );
  } catch (error) {
    return failure(error);
  }
});
