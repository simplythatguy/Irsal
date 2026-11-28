import { failure } from '@/lib/server';
import { readPublicEventSeries } from '@/lib/event-series-store';
import { eventSeriesCalendar } from '@/lib/event-series-calendar';
import { hashEventValue } from '@/lib/event-registration-store';
export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const series = await readPublicEventSeries((await context.params).slug);
    const body = eventSeriesCalendar(series, new URL(request.url).origin);
    const etag = '"' + (await hashEventValue(body)) + '"';
    const headers = {
      'Content-Type': 'text/calendar;charset=utf-8',
      'Content-Disposition': 'inline; filename="event-series.ics"',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      ETag: etag,
    };
    return request.headers.get('If-None-Match') === etag
      ? new Response(null, { status: 304, headers })
      : new Response(body, { headers });
  } catch (error) {
    return failure(error);
  }
}
