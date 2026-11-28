import { withAuth } from '@/lib/auth';
import { failure } from '@/lib/server';
import { readEventInvitations } from '@/lib/event-invitation-store';
export const GET = withAuth(
  async (_request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      return Response.json(await readEventInvitations((await context.params).id), {
        headers: { 'Cache-Control': 'private,no-store' },
      });
    } catch (error) {
      return failure(error);
    }
  },
);
