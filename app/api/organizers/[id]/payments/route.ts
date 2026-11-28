import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { z } from 'zod';
import {
  readOrganizerPayments,
  beginOrganizerConnect,
  refreshOrganizerPayments,
} from '@/lib/organizer-payment-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(
      await readOrganizerPayments((await context.params).id),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request: Request, context: Context) => {
  try {
    const { action } = z
        .object({ action: z.enum(['connect', 'refresh']) })
        .parse(await readJson(request)),
      { id } = await context.params;
    if (action === 'refresh')
      return Response.json(await refreshOrganizerPayments(id), {
        headers: { 'Cache-Control': 'no-store' },
      });
    const result = await beginOrganizerConnect(id, request);
    return Response.json(
      { url: result.url },
      { headers: { 'Set-Cookie': result.cookie, 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
