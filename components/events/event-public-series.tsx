'use client';
import { useEffect, useState } from 'react';
import {
  publicEventSeriesSchema,
  type PublicEventSeries,
} from '@/lib/event-series-public';
import { seriesSubscriptionUrl } from '@/lib/event-series-calendar';
import { formatEventDate } from '@/lib/moment-label';
import { eventClockInstant } from '@/lib/event-dates';

export function EventPublicSeries({ slug }: { slug: string }) {
  const [scope, setScope] = useState<{
    slug: string;
    value: PublicEventSeries | null;
    error: string;
  }>({ slug, value: null, error: '' });
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    void fetch('/api/events/public/' + encodeURIComponent(slug) + '/series', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) throw Error('Other dates could not be loaded.');
        return publicEventSeriesSchema.parse(await response.json());
      })
      .then((value) => {
        if (current) setScope({ slug, value, error: '' });
      })
      .catch((cause) => {
        if (current)
          setScope((previous) => ({
            slug,
            value: previous.slug === slug ? previous.value : null,
            error:
              cause instanceof Error
                ? cause.message
                : 'Other dates could not be loaded.',
          }));
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [slug, reload]);
  const value = scope.slug === slug ? scope.value : null;
  const error = scope.slug === slug ? scope.error : '';
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  if (!error && !value?.events.length) return null;
  return (
    <section
      aria-label="Event dates and calendar"
      className="public-event-about event-public-series"
    >
      {error && (
        <p role="alert">
          {error}{' '}
          <button
            type="button"
            className="public-event-quiet"
            onClick={() => setReload((value) => value + 1)}
          >
            Retry
          </button>
        </p>
      )}
      {value && value.events.length > 1 && (
        <>
          <h2>More dates</h2>
          <ul>
            {value.events
              .filter((event) => !event.current)
              .map((event) => (
                <li key={event.slug}>
                  <a href={'/e/' + event.urlSlug}>{event.title}</a>
                  <span>
                    {formatEventDate(eventClockInstant(event.startsAt, event.timeZone), event.timeZone, {
                      short: true,
                      zone: 'auto',
                    })}
                  </span>
                </li>
              ))}
          </ul>
        </>
      )}
      {!!value?.events.length && origin && (
        <p>
          <a href={seriesSubscriptionUrl(origin, slug)}>
            Subscribe to{' '}
            {value.events.length > 1 ? 'event dates' : 'calendar updates'}
          </a>
        </p>
      )}
    </section>
  );
}
