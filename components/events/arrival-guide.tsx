import { ArrowUpRight, CalendarPlus, MapPin } from 'lucide-react';
import type { PublicEvent } from '@/lib/event-operations';
import { eventLocationUrl } from '@/lib/event-location';
import { placeSearchUrl } from '@/components/event-page/event-page-template';
import { EventLocationMap } from '@/components/event-page/event-location-map';

export const eventCalendarHref = (event: Pick<PublicEvent, 'slug'>) =>
  '/api/events/public/' + event.slug + '/calendar';

/** A published start is enough: without an end the calendar entry marks the start alone. */
export const hasEventCalendar = (event: Pick<PublicEvent, 'startsAt'>) =>
  !!event.startsAt;

/**
 * The pinned spot, then Directions (to the pin, or to the named place) and Add to calendar as
 * outlined equals: the ticket's QR stays its one hero.
 */
export function ArrivalGuide({
  event,
  onlineUrl = '',
}: {
  event: PublicEvent;
  onlineUrl?: string;
}) {
  const place = event.venue || event.location?.address || '';
  const calendar = hasEventCalendar(event);
  const directions = event.location ? eventLocationUrl(event.location) : place ? placeSearchUrl(place) : '';
  return (
    <section className="public-arrival-guide" aria-label="Plan your arrival">
      {event.location && (
        <EventLocationMap
          point={{ lat: event.location.lat, lng: event.location.lng }}
          label={'Map of ' + place}
        />
      )}
      <div className="public-ticket-actions">
        {directions && !(onlineUrl && !event.location) ? (
          <a className="ep-outline" href={directions} target="_blank" rel="noreferrer">
            <MapPin size={16} /> Directions
          </a>
        ) : (
          onlineUrl && (
            <a
              className="ep-primary"
              href={onlineUrl}
              target="_blank"
              rel="noreferrer"
            >
              Join online event <ArrowUpRight size={16} />
            </a>
          )
        )}
        {calendar && (
          <a className="ep-outline" href={eventCalendarHref(event)}>
            <CalendarPlus size={16} /> Add to calendar
          </a>
        )}
        {event.location && onlineUrl && (
          <a
            className="ep-outline"
            href={onlineUrl}
            target="_blank"
            rel="noreferrer"
          >
            Join online <ArrowUpRight size={16} />
          </a>
        )}
      </div>
    </section>
  );
}
