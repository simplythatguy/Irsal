import { withAuth } from '@/lib/auth';
import { cancelEventCommunication } from '@/lib/event-communication-store';
import { failure, readJson } from '@/lib/server';

export const POST = withAuth(async (request: Request, context: { params: Promise<{ id: string; receiptId: string }> }) => {
  try {
    const input = await readJson(request);
    const { id, receiptId } = await context.params;
    return Response.json(await cancelEventCommunication(id, receiptId, input), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
});
