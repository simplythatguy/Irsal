import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { confirmEventBatch } from '@/lib/event-message-store';
type Context = { params: Promise<{ id: string; batchId: string }> };
export const POST = withAuth(async (request: Request, context: Context) => {
  try {
    const { id, batchId } = await context.params;
    return Response.json(
      await confirmEventBatch(id, batchId, await readJson(request), 'invitation'),
      { headers: { 'Cache-Control': 'private,no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
