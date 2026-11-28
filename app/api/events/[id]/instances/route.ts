import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { createEventSeries, readEventSeries } from '@/lib/event-series-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(await readEventSeries((await context.params).id));
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await createEventSeries(
        (await context.params).id,
        await readJson(request),
      ),
      { status: 201 },
    );
  } catch (error) {
    return failure(error);
  }
});
