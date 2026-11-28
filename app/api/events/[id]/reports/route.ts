import { withAuth } from '@/lib/auth';
import { failure } from '@/lib/server';
import { eventRegistrationReport } from '@/lib/event-ticketing-store';
export const GET = withAuth(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      return Response.json(
        await eventRegistrationReport(
          (await context.params).id,
          Object.fromEntries(new URL(request.url).searchParams),
        ),
      );
    } catch (error) {
      return failure(error);
    }
  },
);
