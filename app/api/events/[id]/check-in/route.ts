import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { checkInEventTicket } from '@/lib/event-ticketing-store';
export const POST = withAuth(async (request: Request, context: { params: Promise<{ id: string }> }) => {
  try { return Response.json(await checkInEventTicket((await context.params).id, await readJson(request))); }
  catch (error) { return failure(error); }
});
