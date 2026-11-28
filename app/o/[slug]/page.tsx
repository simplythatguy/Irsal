import type { Metadata } from 'next';
import { cache } from 'react';
import { readPublicOrganizer } from '@/lib/event-discovery-store';
import { OrganizerPage } from '@/components/events/event-discovery';
import '../../e/event-page.css';
import '../../events/discovery.css';
export const dynamic = 'force-dynamic';
const load = cache(async (slug: string) => {
  try {
    return await readPublicOrganizer(slug);
  } catch {
    return null;
  }
});
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const value = await load((await params).slug);
  return value
    ? { title: value.name, description: value.bio.slice(0, 200) }
    : {
        title: 'Organizer unavailable',
        robots: { index: false, follow: false },
      };
}
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <OrganizerPage key={slug} slug={slug} initial={await load(slug)} />;
}
