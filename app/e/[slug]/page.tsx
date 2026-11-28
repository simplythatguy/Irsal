import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { cache } from 'react';
import { readPublicEvent } from '@/lib/event-registration-store';
import { eventDateLine } from '@/lib/event-page-state';
import { PublicEventPage } from './public-event-page';
import '../event-page.css';
export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ slug: string }> };
const publishedEvent = cache(async (slug: string) => {
  try {
    return await readPublicEvent(slug);
  } catch {
    return null;
  }
});
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const event = await publishedEvent(slug);
  if (!event)
    return {
      title: 'Event unavailable',
      robots: { index: false, follow: false },
    };
  const host = (await headers()).get('host') ?? '';
  const origin =
    /^localhost(?::\d+)?$/.test(host) || /^127\.0\.0\.1(?::\d+)?$/.test(host)
      ? 'http://' + host
      : 'https://irsal.ai';
  const description =
    event.description.slice(0, 200) ||
    [event.date, event.time, event.venue].filter(Boolean).join(' · ');
  return {
    metadataBase: new URL(origin),
    title: event.title,
    description,
    alternates: { canonical: '/e/' + (event.canonicalSlug ?? slug) },
    robots: {
      index: event.ticketing?.listing === 'public',
      follow: event.ticketing?.listing === 'public',
    },
    openGraph: {
      title: event.title,
      description,
      type: 'website',
      url: '/e/' + (event.canonicalSlug ?? slug),
      ...(event.cover
        ? { images: [{ url: event.cover, alt: event.title }] }
        : {}),
    },
    twitter: {
      card: event.cover ? 'summary_large_image' : 'summary',
      title: event.title,
      description,
    },
  };
}
export default async function EventPage({ params }: Props) {
  const { slug } = await params;
  const event = await publishedEvent(slug);
  return (
    <PublicEventPage
      key={slug}
      slug={slug}
      initialEvent={event}
      initialDateLine={event ? eventDateLine(event, event) : undefined}
    />
  );
}
