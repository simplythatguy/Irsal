import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import {
  readEventCommunications,
  submitEventCommunication,
} from '@/lib/event-communication-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(
      await readEventCommunications((await context.params).id),
      {
        headers: { 'Cache-Control': 'private,no-store' },
      },
    );
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await submitEventCommunication(
        (await context.params).id,
        await readJson(request),
      ),
      {
        headers: { 'Cache-Control': 'private,no-store' },
      },
    );
  } catch (error) {
    return failure(error);
  }
});
