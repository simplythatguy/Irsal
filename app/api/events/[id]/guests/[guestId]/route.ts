import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import {
  deleteEventGuest,
  updateEventGuest,
} from '@/lib/event-operations-store';
type Context = { params: Promise<{ id: string; guestId: string }> };
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    const { id, guestId } = await context.params;
    return Response.json(
      await updateEventGuest(id, guestId, await readJson(request)),
    );
  } catch (error) {
    return failure(error);
  }
});
export const DELETE = withAuth(async (request: Request, context: Context) => {
  try {
    const { id, guestId } = await context.params;
    const { revision } = z
      .object({ revision: z.number().int().min(1) })
      .parse(await readJson(request));
    return Response.json(await deleteEventGuest(id, guestId, revision));
  } catch (error) {
    return failure(error);
  }
});
