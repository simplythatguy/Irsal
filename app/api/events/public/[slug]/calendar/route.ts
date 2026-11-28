import { failure, ApiError } from '@/lib/server';
import { readPublicEvent } from '@/lib/event-registration-store';
import { eventCalendar } from '@/lib/event-ticketing';
export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const event = await readPublicEvent((await context.params).slug);
    if (!event.startsAt) throw new ApiError('The host has not set an exact start time.', 409);
    return new Response(eventCalendar(event, new URL('/e/' + event.slug, request.url).href), { headers: { 'Content-Type': 'text/calendar;charset=utf-8', 'Content-Disposition': 'attachment; filename="event.ics"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch (error) { return failure(error); }
}
