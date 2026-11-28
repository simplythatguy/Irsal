import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { readEventRegistration } from '@/lib/event-operations-store';
import { saveEventLink } from '@/lib/event-link-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(
      await readEventRegistration((await context.params).id),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await saveEventLink((await context.params).id, await readJson(request)),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
