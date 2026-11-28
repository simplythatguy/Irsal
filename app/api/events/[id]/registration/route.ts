import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { readEventRegistration } from '@/lib/event-operations-store';
import { saveEventRegistration } from '@/lib/event-registration-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(
      await readEventRegistration((await context.params).id),
    );
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await saveEventRegistration(
        (await context.params).id,
        await readJson(request),
      ),
    );
  } catch (error) {
    return failure(error);
  }
});
