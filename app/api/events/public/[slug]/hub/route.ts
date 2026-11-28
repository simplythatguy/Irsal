import { failure } from '@/lib/server';
import { ApiError, checkOrigin, readRequestBytes } from '@/lib/http-security';
import { eventPublicRateLimit } from '@/lib/event-registration-store';
import { handleAttendeeHub } from '@/lib/event-engagement-store';
export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    checkOrigin(request);
    if (request.headers.get('origin') !== new URL(request.url).origin)
      throw new ApiError('Open this confirmation on the event website.', 403);
    if (
      request.headers.get('Content-Type')?.split(';')[0].trim() !==
      'application/json'
    )
      throw new ApiError('Send this request as JSON.', 415);
    await eventPublicRateLimit(request, 'attendee-hub', 240);
    let input: unknown;
    try {
      input = JSON.parse(
        new TextDecoder().decode(await readRequestBytes(request, 12000)),
      );
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('The request could not be read.');
    }
    return Response.json(
      await handleAttendeeHub((await context.params).slug, input),
      { headers: { 'Cache-Control': 'private, no-store', Vary: 'Origin' } },
    );
  } catch (error) {
    const response = failure(error);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
}
