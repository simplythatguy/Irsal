import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { reviewEventCommunication } from '@/lib/event-communication-store';
export const POST = withAuth(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      return Response.json(
        await reviewEventCommunication(
          (await context.params).id,
          await readJson(request),
        ),
        {
          status: 201,
          headers: { 'Cache-Control': 'private,no-store' },
        },
      );
    } catch (error) {
      return failure(error);
    }
  },
);
