'use client';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';

// A chunk that fails to load leaves the drawn map in place.
const LiveLocationMap = lazy(() =>
  import('./live-location-map').catch(() => ({ default: () => null })),
);

/** A drawn map with a pin, not a raster image: the fallback without Google Maps. */
export function EventMap({ label, covered }: { label: string; covered?: boolean }) {
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- A drawn map with a pin, not a raster image.
    <div className="ep-map" role="img" aria-label={label} aria-hidden={covered || undefined}>
      <MapPin className="ep-map-pin" size={30} strokeWidth={1.4} aria-hidden="true" />
    </div>
  );
}

type LiveState = 'far' | 'near' | 'shown' | 'unavailable';

/**
 * The reviewed pin on Studio's read-only map. Its code and Google Maps load only once the box
 * is near the viewport; until the map is drawn, or without a Maps key, the drawn map stays.
 */
export function EventLocationMap({
  point,
  label,
}: {
  point: { lat: number; lng: number };
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<LiveState>('far');
  useEffect(() => {
    const element = box.current;
    if (!element || live !== 'far') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLive('near');
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [live]);
  return (
    <div className="ep-location-map" ref={box}>
      <EventMap label={label} covered={live === 'shown'} />
      {(live === 'near' || live === 'shown') && (
        <Suspense fallback={null}>
          <LiveLocationMap
            point={point}
            label={label}
            onShown={() => setLive('shown')}
            onUnavailable={() => setLive('unavailable')}
          />
        </Suspense>
      )}
    </div>
  );
}
