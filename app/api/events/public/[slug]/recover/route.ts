import { failure } from '@/lib/server';
import { checkOrigin, readRequestBytes, ApiError } from '@/lib/http-security';
import { eventPublicRateLimit } from '@/lib/event-registration-store';
import { communicationRecoverySchema } from '@/lib/event-communications';
import { recoverEventConfirmation } from '@/lib/event-communication-store';
import { emailDigest } from '@/lib/event-email-crypto';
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
    await eventPublicRateLimit(request, 'confirmation-recovery', 10);
    let input: unknown;
    try {
      input = JSON.parse(
        new TextDecoder().decode(await readRequestBytes(request, 2000)),
      );
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('The request could not be read.');
    }
    const value = communicationRecoverySchema.parse(input);
    // This scope intentionally excludes IP, preventing distributed recipient flooding.
    const digest = await emailDigest(value.email);
    await eventPublicRateLimit(
      new Request(request.url),
      'confirmation-recipient/' + digest,
      3,
    );
    return Response.json(
      await recoverEventConfirmation((await context.params).slug, value),
      {
        status: 202,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  } catch (error) {
    return failure(error);
  }
}
