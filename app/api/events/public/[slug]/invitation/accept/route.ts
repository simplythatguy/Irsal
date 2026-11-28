import { failure } from '@/lib/server';
import { checkOrigin, readRequestBytes, ApiError } from '@/lib/http-security';
import { eventPublicRateLimit } from '@/lib/event-registration-store';
import { acceptPublicInvitation } from '@/lib/event-invitation-store';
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
    await eventPublicRateLimit(request, 'invitation-accept', 20);
    let input: unknown;
    try {
      input = JSON.parse(
        new TextDecoder().decode(await readRequestBytes(request, 60000)),
      );
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('The request could not be read.');
    }
    return Response.json(await acceptPublicInvitation((await context.params).slug, input), {
      status: 201, headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return failure(error);
  }
}
