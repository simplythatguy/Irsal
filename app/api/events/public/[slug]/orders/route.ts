import { failure } from '@/lib/server';
import { checkOrigin, readRequestBytes, ApiError } from '@/lib/http-security';
import { eventPublicRateLimit } from '@/lib/event-registration-store';
import { registerEventOrder, manageEventOrder } from '@/lib/event-order-store';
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
    await eventPublicRateLimit(request, 'orders', 120);
    let input: unknown;
    try {
      input = JSON.parse(
        new TextDecoder().decode(await readRequestBytes(request, 500000)),
      );
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('The request could not be read.');
    }
    const { slug } = await context.params;
    const manage = new URL(request.url).searchParams.get('manage') === 'true';
    return Response.json(
      await (manage
        ? manageEventOrder(slug, input)
        : registerEventOrder(slug, input)),
      { status: manage ? 200 : 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
}
