import type { PublicEventSeries } from './event-series-public';

const escapeText = (value: string) =>
  value
    .replaceAll('\\', '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,');
const stamp = (value: string) =>
  new Date(value)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
export function eventSeriesCalendar(series: PublicEventSeries, origin: string) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Irsal//Events//EN',
    'CALSCALE:GREGORIAN',
    'X-PUBLISHED-TTL:PT1H',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  ];
  for (const event of series.events) {
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + event.slug + '@irsal',
      'SEQUENCE:' + event.revision,
      'DTSTAMP:' + stamp(event.updatedAt),
      'DTSTART:' + stamp(event.startsAt),
      'DTEND:' + stamp(event.endsAt),
      'SUMMARY:' + escapeText(event.title),
      'DESCRIPTION:' + escapeText(event.description),
      'LOCATION:' + escapeText(event.venue),
      'URL:' + escapeText(new URL('/e/' + event.urlSlug, origin).href),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return (
    lines
      .map((line) => {
        const folded: string[] = [];
        let part = '',
          bytes = 0;
        for (const char of line) {
          const size = new TextEncoder().encode(char).length;
          if (bytes + size > 75) {
            folded.push(part);
            part = ' ';
            bytes = 1;
          }
          part += char;
          bytes += size;
        }
        folded.push(part);
        return folded.join('\r\n');
      })
      .join('\r\n') + '\r\n'
  );
}
export function seriesSubscriptionUrl(origin: string, slug: string) {
  const url = new URL(
    '/api/events/public/' + encodeURIComponent(slug) + '/series/calendar',
    origin,
  );
  return url.href.replace(/^https?:/, 'webcal:');
}
