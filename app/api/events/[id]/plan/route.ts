import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { readEventPlan, saveEventPlan } from '@/lib/event-operations-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(await readEventPlan((await context.params).id));
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await saveEventPlan((await context.params).id, await readJson(request)),
    );
  } catch (error) {
    return failure(error);
  }
});
