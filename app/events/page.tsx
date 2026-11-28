import type { Metadata } from 'next';
import { readEventDirectory } from '@/lib/event-discovery-store';
import { EventDiscovery } from '@/components/events/event-discovery';
import {
  discoveryRequestSearch,
  readDiscoveryLocation,
} from '@/lib/event-discovery-navigation';
import '../e/event-page.css';
import './discovery.css';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Find your next gathering',
  description:
    'Discover community events, workshops, music and more with Irsal.',
};
export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  let initial = null,
    initialError = '';
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (typeof value === 'string') params.set(key, value);
  const initialView = readDiscoveryLocation(params.toString());
  try {
    // Device bookmarks remain in the browser and still require public filtering.
    if (!initialView.onlySaved)
      initial = await readEventDirectory(
        Object.fromEntries(
          new URLSearchParams(discoveryRequestSearch(initialView, [])),
        ),
      );
  } catch {
    initialError = 'Events could not be loaded. Please try again.';
  }
  return (
    <EventDiscovery
      initial={initial}
      initialError={initialError}
      initialView={initialView}
    />
  );
}
