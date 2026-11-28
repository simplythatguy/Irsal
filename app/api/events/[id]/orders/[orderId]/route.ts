import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { readOwnedOrder, changeOwnedOrder } from '@/lib/event-order-store';
type Context = { params: Promise<{ id: string; orderId: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    const { id, orderId } = await context.params;
    return Response.json(await readOwnedOrder(id, orderId), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    const { id, orderId } = await context.params;
    return Response.json(
      await changeOwnedOrder(id, orderId, await readJson(request)),
    );
  } catch (error) {
    return failure(error);
  }
});
