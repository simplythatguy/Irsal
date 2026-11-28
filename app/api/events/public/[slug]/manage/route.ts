import { failure } from '@/lib/server';
import { checkOrigin, readRequestBytes, ApiError } from '@/lib/http-security';
import {
  manageEventRsvp,
  eventPublicRateLimit,
} from '@/lib/event-registration-store';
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
      throw new ApiError('Send this request as JSON.', 415);
    const { slug } = await context.params;
    await eventPublicRateLimit(request, 'manage', 120);
    let input: unknown;
    try {
      input = JSON.parse(
        new TextDecoder().decode(await readRequestBytes(request, 60000)),
      );
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('The request could not be read.');
    }
    return Response.json(await manageEventRsvp(slug, input), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return failure(error);
  }
}
