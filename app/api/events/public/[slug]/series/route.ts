import { failure } from '@/lib/server';
import { readPublicEventSeries } from '@/lib/event-series-store';
export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    return Response.json(
      await readPublicEventSeries((await context.params).slug),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
}
