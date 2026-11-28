import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { importEventGuests } from '@/lib/event-operations-store';
export const POST = withAuth(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      return Response.json(
        await importEventGuests(
          (await context.params).id,
          await readJson(request),
        ),
      );
    } catch (error) {
      return failure(error);
    }
  },
);
