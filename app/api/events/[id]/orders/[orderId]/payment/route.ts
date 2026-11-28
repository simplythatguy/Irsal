import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { manageOwnedPayment } from '@/lib/event-payment-store';

export const POST = withAuth(
  async (
    request: Request,
    context: { params: Promise<{ id: string; orderId: string }> },
  ) => {
    try {
      const { id, orderId } = await context.params;
      return Response.json(
        await manageOwnedPayment(id, orderId, await readJson(request)),
        { headers: { 'Cache-Control': 'no-store' } },
      );
    } catch (error) {
      return failure(error);
    }
  },
);
