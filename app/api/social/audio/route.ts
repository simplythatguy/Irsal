import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { readJson, failure } from '@/lib/server';
import {
  favoriteShareAudio,
  readShareAudio,
  previewShareAudio,
} from '@/lib/zernio-audio';
const account = z.string().min(1).max(100),
  country = z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional();
export const GET = withAuth(async (request: Request) => {
  try {
    await rateLimit(`share-audio:${requestUser().id}`, 120, 3600);
    const q = new URL(request.url).searchParams,
      id = account.parse(q.get('account')),
      region = country.parse(q.get('country') || undefined);
    if (q.has('preview'))
      return await previewShareAudio(
        id,
        z
          .string()
          .regex(/^\d{1,40}$/)
          .parse(q.get('preview')),
        region,
      );
    return Response.json(await readShareAudio(id, region), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request) => {
  try {
    await rateLimit(`share-audio-write:${requestUser().id}`, 60, 3600);
    const input = z
      .object({
        accountId: account,
        id: z.string().regex(/^\d{1,40}$/),
        favorite: z.boolean(),
        country,
      })
      .strict()
      .parse(await readJson(request));
    return Response.json(
      await favoriteShareAudio(
        input.accountId,
        input.id,
        input.favorite,
        input.country,
      ),
    );
  } catch (error) {
    return failure(error);
  }
});
