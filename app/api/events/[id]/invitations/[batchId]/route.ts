import { withAuth } from '@/lib/auth';
import { failure } from '@/lib/server';
import { readEventInvitationBatch } from '@/lib/event-invitation-store';
type Context = { params: Promise<{ id: string; batchId: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    const { id, batchId } = await context.params;
    return Response.json(await readEventInvitationBatch(id, batchId), {
      headers: { 'Cache-Control': 'private,no-store' },
    });
  } catch (error) {
    return failure(error);
  }
});
