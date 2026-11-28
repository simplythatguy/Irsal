import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import {
  readEventEngagement,
  writeEventEngagement,
} from '@/lib/event-engagement-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (request: Request, context: Context) => {
  try {
    const query = new URL(request.url).searchParams;
    const round = query.has('round')
      ? z.coerce.number().int().min(0).max(100).parse(query.get('round'))
      : undefined;
    const page = query.has('page')
      ? z.coerce.number().int().min(1).max(800).parse(query.get('page'))
      : 1;
    return Response.json(
      await readEventEngagement((await context.params).id, round, page),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await writeEventEngagement(
        (await context.params).id,
        await readJson(request),
      ),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
