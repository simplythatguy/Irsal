import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import {
  readEventDiscounts,
  saveEventDiscounts,
} from '@/lib/event-discount-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(await readEventDiscounts((await context.params).id), {
      headers: { 'Cache-Control': 'private,no-store' },
    });
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await saveEventDiscounts(
        (await context.params).id,
        await readJson(request),
      ),
      { headers: { 'Cache-Control': 'private,no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});

export const PUT = POST;
