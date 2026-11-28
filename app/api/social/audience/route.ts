import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure, readJson } from '@/lib/server';
import { audienceKinds } from '@/lib/social-audience-contract';
import {
  listAudience,
  audienceDetail,
  createAudience,
  actAudience,
} from '@/lib/social-audience';
export const GET = withAuth(async (request: Request) => {
  try {
    await rateLimit(`audience-read:${requestUser().id}`, 240, 3600);
    const q = new URL(request.url).searchParams,
      kind = z.enum(audienceKinds).parse(q.get('kind') ?? 'contacts'),
      account = z
        .string()
        .max(100)
        .optional()
        .parse(q.get('account') ?? undefined),
      id = z
        .string()
        .max(150)
        .optional()
        .parse(q.get('id') ?? undefined),
      skip = z.coerce
        .number()
        .int()
        .min(0)
        .max(100000)
        .parse(q.get('skip') ?? 0);
    return Response.json(
      id
        ? await audienceDetail(kind, id, z.string().parse(account), skip)
        : await listAudience(
            kind,
            account,
            skip,
            z
              .string()
              .max(200)
              .parse(q.get('search') ?? ''),
          ),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return failure(e);
  }
});
export const POST = withAuth(async (request: Request) => {
  try {
    await rateLimit(`audience-write:${requestUser().id}`, 120, 3600);
    return Response.json(await createAudience(await readJson(request)));
  } catch (e) {
    return failure(e);
  }
});
export const PATCH = withAuth(async (request: Request) => {
  try {
    await rateLimit(`audience-write:${requestUser().id}`, 120, 3600);
    return Response.json(await actAudience(await readJson(request)));
  } catch (e) {
    return failure(e);
  }
});
