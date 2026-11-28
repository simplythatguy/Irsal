import { failure } from '@/lib/server';
import { ApiError, checkOrigin, readRequestBytes } from '@/lib/http-security';
import { eventPublicRateLimit } from '@/lib/event-registration-store';
import { createPublicOrderQuote } from '@/lib/event-discount-store';
export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    checkOrigin(request);
    if (
      request.headers.get('Content-Type')?.split(';')[0].trim() !==
      'application/json'
    )
      throw new ApiError('Send the ticket selection as JSON.', 415);
    await eventPublicRateLimit(request, 'order-quote', 60);
    let input: unknown;
    try {
      input = JSON.parse(
        new TextDecoder().decode(await readRequestBytes(request, 12000)),
      );
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('The ticket selection could not be read.');
    }
    return Response.json(
      await createPublicOrderQuote((await context.params).slug, input),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
}
