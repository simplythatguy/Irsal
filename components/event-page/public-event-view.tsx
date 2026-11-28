'use client';
import type { ReactNode } from 'react';
import type { PublicEvent } from '@/lib/event-operations';
import { clockTime, type GuestPageState } from '@/lib/event-page-state';
import { EventPublicSeries } from '@/components/events/event-public-series';
import { eventCalendarHref, hasEventCalendar } from '@/components/events/arrival-guide';
import { EventPageTemplate } from './event-page-template';
import type { MoreMenuItem } from './event-more-menu';

export function publicShareUrl(event: PublicEvent) {
  return location.origin + '/e/' + (event.canonicalSlug ?? event.slug);
}

/** The guest More menu; handlers the caller omits stay out of the menu. */
export function publicMoreItems(
  event: PublicEvent,
  handlers: {
    onShareLink: () => void;
    onFindTicket?: () => void;
    onCancelRegistration?: () => void;
    onLeaveWaitlist?: () => void;
  },
): MoreMenuItem[] {
  return [
    ...(hasEventCalendar(event)
      ? [{ label: 'Add to calendar', href: eventCalendarHref(event), download: true }]
      : []),
    { label: 'Share link', onSelect: handlers.onShareLink },
    ...(event.ticketing?.contactEmail
      ? [{ label: 'Contact host', href: 'mailto:' + event.ticketing.contactEmail }]
      : []),
    ...(event.website && /^https?:\/\//i.test(event.website)
      ? [{ label: 'Host website', href: event.website, external: true }]
      : []),
    ...(handlers.onFindTicket ? [{ label: 'Find my ticket', onSelect: handlers.onFindTicket }] : []),
    ...(handlers.onCancelRegistration
      ? [{ label: 'Cancel registration', onSelect: handlers.onCancelRegistration }]
      : []),
    ...(handlers.onLeaveWaitlist
      ? [{ label: 'Leave waitlist', onSelect: handlers.onLeaveWaitlist }]
      : []),
    {
      label: 'Report',
      danger: true,
      onSelect: () => {
        location.href =
          'mailto:team@irsal.ai?subject=' +
          encodeURIComponent('Report event ' + publicShareUrl(event));
      },
    },
  ];
}

/** The reviewed public event, rendered the same for guests at /e/:slug and for View as guest. */
export function PublicEventView({
  slug,
  event,
  dateLine,
  status,
  actions,
  afterActions,
}: {
  slug: string;
  event: PublicEvent;
  dateLine: string;
  status: GuestPageState['status'];
  actions: ReactNode;
  afterActions?: ReactNode;
}) {
  return (
    <EventPageTemplate
      poster={event.cover ? { src: event.cover, alt: 'Poster for ' + event.title } : null}
      title={event.title}
      dateLine={dateLine}
      placeLine={event.venue || event.location?.address || ''}
      status={status}
      actions={actions}
      afterActions={afterActions}
      about={event.description}
      location={
        event.venue || event.location
          ? {
              venue: event.venue,
              ...(event.location
                ? {
                    address: event.location.address,
                    point: { lat: event.location.lat, lng: event.location.lng },
                  }
                : {}),
            }
          : null
      }
      hostedBy={
        event.organizer || event.organizerName
          ? {
              name: event.organizer || event.organizerName!,
              ...(event.organizerSlug ? { href: '/o/' + event.organizerSlug } : {}),
            }
          : null
      }
    >
      <EventPublicSeries slug={slug} />
      {!!event.ticketing?.agenda.length && (
        <section className="ep-section public-event-agenda" aria-labelledby="ep-agenda">
          <h2 id="ep-agenda">What’s happening</h2>
          {event.ticketing.agenda.map((item) => (
            <div key={item.id}>
              <time>{clockTime(item.time)}</time>
              <div>
                <h3>{item.title}</h3>
                {item.description && <p>{item.description}</p>}
              </div>
            </div>
          ))}
        </section>
      )}
      {!!event.ticketing?.faqs.length && (
        <section className="ep-section public-event-faq" aria-labelledby="ep-faq">
          <h2 id="ep-faq" tabIndex={-1}>
            Good to know
          </h2>
          {event.ticketing.faqs.map((item) => (
            <details key={item.id}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </section>
      )}
    </EventPageTemplate>
  );
}
