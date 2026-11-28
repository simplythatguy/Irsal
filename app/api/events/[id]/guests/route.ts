import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { addEventGuest, readEventGuests } from '@/lib/event-operations-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (request: Request, context: Context) => {
  try {
    const params = new URL(request.url).searchParams;
    return Response.json(
      await readEventGuests((await context.params).id, {
        search: params.get('search') ?? '',
        status: params.get('status') ?? 'all',
        cursor: params.get('cursor') ?? '',
      }),
    );
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await addEventGuest((await context.params).id, await readJson(request)),
      { status: 201 },
    );
  } catch (error) {
    return failure(error);
  }
});
