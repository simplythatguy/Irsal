'use client';
import { useEffect, useEffectEvent, useState } from 'react';
import { loadGoogleMaps, PUBLIC_MAPS_CONFIG } from '@/lib/google-maps-client';
import {
  LocationMapView,
  useLocationMap,
} from '@/components/location/location-map-view';

type Props = {
  point: { lat: number; lng: number };
  label: string;
  onShown: () => void;
  onUnavailable: () => void;
};

/** Studio's map view without Pin mode: guests look, move around and recenter; nothing writes. */
export default function LiveLocationMap(props: Props) {
  const [connected, setConnected] = useState(false);
  const unavailable = useEffectEvent(props.onUnavailable);
  useEffect(() => {
    let current = true;
    loadGoogleMaps(PUBLIC_MAPS_CONFIG).then(
      () => {
        if (current) setConnected(true);
      },
      () => {
        if (current) unavailable();
      },
    );
    return () => {
      current = false;
    };
  }, []);
  return connected ? <ReadOnlyMap {...props} /> : null;
}

function ReadOnlyMap({ point, label, onShown, onUnavailable }: Props) {
  const map = useLocationMap({ point, origin: point, configUrl: PUBLIC_MAPS_CONFIG });
  const [shown, setShown] = useState(false);
  if (!shown && map.status.kind === 'ready') setShown(true);
  // A map that never drew leaves the drawn one; a later 3D failure keeps its own recovery.
  const failed = !shown && map.status.kind === 'error';
  const reportShown = useEffectEvent(onShown);
  const reportUnavailable = useEffectEvent(onUnavailable);
  useEffect(() => {
    if (shown) reportShown();
  }, [shown]);
  useEffect(() => {
    if (failed) reportUnavailable();
  }, [failed]);
  return (
    <div className="ep-location-live" data-shown={shown || undefined}>
      <LocationMapView map={map} label={label} />
    </div>
  );
}
