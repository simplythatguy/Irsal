import { withAuth } from '@/lib/auth';
import { failure } from '@/lib/server';
import { readOwnedOrders } from '@/lib/event-order-store';
export const GET = withAuth(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      return Response.json(
        await readOwnedOrders(
          (await context.params).id,
          Object.fromEntries(new URL(request.url).searchParams),
        ),
        { headers: { 'Cache-Control': 'no-store' } },
      );
    } catch (error) {
      return failure(error);
    }
  },
);
