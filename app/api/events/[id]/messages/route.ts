import { withAuth } from '@/lib/auth';
import { failure } from '@/lib/server';
import { readEventMessages } from '@/lib/event-message-store';
export const GET = withAuth(
  async (_request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      return Response.json(await readEventMessages((await context.params).id), {
        headers: { 'Cache-Control': 'private,no-store' },
      });
    } catch (error) {
      return failure(error);
    }
  },
);
