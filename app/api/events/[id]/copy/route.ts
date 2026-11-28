import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { createEventCopy, readEventCopy } from '@/lib/event-copy-store';

type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(await readEventCopy((await context.params).id));
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await createEventCopy((await context.params).id, await readJson(request)),
    );
  } catch (error) {
    return failure(error);
  }
});
