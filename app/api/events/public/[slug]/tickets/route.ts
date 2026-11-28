import { failure } from '@/lib/server';
import { checkOrigin, readRequestBytes, ApiError } from '@/lib/http-security';
import { readPublicEvent, eventPublicRateLimit } from '@/lib/event-registration-store';
import { z } from 'zod';
export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    checkOrigin(request);
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') throw new ApiError('Send this request as JSON.', 415);
    await eventPublicRateLimit(request, 'ticket-access', 40);
    const raw = new TextDecoder().decode(await readRequestBytes(request, 1024));
    let input: unknown; try { input = JSON.parse(raw); } catch { throw new ApiError('The request could not be read.'); }
    const value = z.object({ accessCode: z.string().trim().min(1).max(80) }).parse(input);
    return Response.json(await readPublicEvent((await context.params).slug, value.accessCode), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
}
