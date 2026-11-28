import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import {
  readEventSessions,
  writeEventSessions,
} from '@/lib/event-sessions-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(await readEventSessions((await context.params).id), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await writeEventSessions(
        (await context.params).id,
        await readJson(request),
      ),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
