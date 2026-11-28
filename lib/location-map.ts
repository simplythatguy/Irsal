import {
  centerMapOnSurface,
  googleMapsMapId,
  loadGoogleMaps,
  readMapPoint,
  watchGoogleMapsFailure,
  type GoogleMapType,
  type Map3D,
  type MapPoint,
} from './google-maps-client';
import { pinDistanceMetres } from './event-workspace';

export type LocationMapType = GoogleMapType;
export type LocationMapMode = '2d' | '3d';
export type LocationCameraAction =
  | { kind: 'pan'; direction: 'up' | 'down' | 'left' | 'right' }
  | { kind: 'zoom'; direction: 'in' | 'out' }
  | { kind: 'rotate'; direction: 'left' | 'right' }
  | { kind: 'tilt'; direction: 'up' | 'down' };
export type LocationMapHandle = {
  setPoint(point: MapPoint): void;
  setPinMode(enabled: boolean): void;
  setMapType(type: LocationMapType): void;
  recenter(point: MapPoint): void;
  dispose(): void;
} & (
  | { mode: '2d' }
  | { mode: '3d'; adjustCamera(action: LocationCameraAction): void }
);

function finiteCameraValue(value: number | undefined, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A Maps control position by name, read from the loaded SDK. */
function controlPosition(name: string): number | undefined {
  const maps = (
    window as Window & {
      google?: { maps?: { ControlPosition?: Record<string, number> } };
    }
  ).google?.maps;
  return maps?.ControlPosition?.[name];
}

function recenterDuration(center: MapPoint | null, point: MapPoint) {
  return !center ||
    pinDistanceMetres(center, point) > 10000000 ||
    document.documentElement.dataset.reduceMotion === 'true' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 0
    : 900;
}

function wrapHeading(heading: number) {
  return ((heading % 360) + 360) % 360;
}

function panMapPoint(
  point: MapPoint,
  bearing: number,
  distance: number,
): MapPoint {
  const radians = Math.PI / 180;
  const latitude = point.lat * radians;
  const longitude = point.lng * radians;
  const heading = bearing * radians;
  const arc = distance / 6371008.8;
  const nextLatitude = Math.asin(
    Math.max(
      -1,
      Math.min(
        1,
        Math.sin(latitude) * Math.cos(arc) +
          Math.cos(latitude) * Math.sin(arc) * Math.cos(heading),
      ),
    ),
  );
  const nextLongitude =
    longitude +
    Math.atan2(
      Math.sin(heading) * Math.sin(arc) * Math.cos(latitude),
      Math.cos(arc) - Math.sin(latitude) * Math.sin(nextLatitude),
    );
  return {
    lat: nextLatitude / radians,
    lng: ((nextLongitude / radians + 540) % 360) - 180,
  };
}

function adjustMapCamera(map: Map3D, action: LocationCameraAction) {
  const range = Math.max(
    25,
    Math.min(100000, finiteCameraValue(map.range, 700)),
  );
  const tilt = Math.max(0, Math.min(80, finiteCameraValue(map.tilt, 60)));
  const heading = wrapHeading(finiteCameraValue(map.heading, 0));
  switch (action.kind) {
    case 'pan': {
      const center = readMapPoint(map.center);
      if (!center) return;
      const bearings = { up: 0, right: 90, down: 180, left: -90 };
      const point = panMapPoint(
        center,
        heading + bearings[action.direction],
        range * 0.25,
      );
      centerMapOnSurface(map, point, { range, tilt, heading });
      break;
    }
    case 'zoom':
      map.range = Math.max(
        25,
        Math.min(100000, range * (action.direction === 'in' ? 1 / 1.5 : 1.5)),
      );
      break;
    case 'rotate':
      map.heading = wrapHeading(
        heading + (action.direction === 'left' ? -15 : 15),
      );
      break;
    case 'tilt':
      map.tilt = Math.max(
        0,
        Math.min(80, tilt + (action.direction === 'up' ? 10 : -10)),
      );
      break;
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

export function createLocationMap({
  host,
  point,
  mode = '2d',
  mapType = 'roadmap',
  signal,
  onPin,
  onError,
  configUrl,
}: {
  host: HTMLElement;
  point: MapPoint;
  mode?: LocationMapMode;
  mapType?: LocationMapType;
  signal: AbortSignal;
  /** Omitted for a read-only map: clicks and Enter never place a pin. */
  onPin?: (point: MapPoint) => void;
  onError: (error: Error) => void;
  configUrl?: string;
}): Promise<LocationMapHandle> {
  return new Promise((resolve, reject) => {
    let lifecycle: 'loading' | 'ready' | 'disposed' = 'loading';
    const isDisposed = () => lifecycle === 'disposed';
    let pinMode = false;
    const cleanup: (() => void)[] = [];
    const setPinMode = (enabled: boolean) => {
      if (lifecycle !== 'disposed') pinMode = enabled && !!onPin;
    };
    const watchCameraInput = (stop: () => void) => {
      const events = ['pointerdown', 'wheel', 'keydown', 'touchstart'];
      for (const event of events)
        host.addEventListener(event, stop, { capture: true, passive: true });
      cleanup.push(() => {
        stop();
        for (const event of events) host.removeEventListener(event, stop, true);
      });
    };
    const watchPinKeyboard = (center: () => MapPoint | null) => {
      const place = (event: KeyboardEvent) => {
        if (
          lifecycle !== 'ready' ||
          !pinMode ||
          event.key !== 'Enter' ||
          event.repeat ||
          event.isComposing ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event
            .composedPath()
            .some(
              (target) =>
                target instanceof Element &&
                target.matches(
                  'button, a, input, select, textarea, [role="button"], [contenteditable="true"]',
                ),
            )
        )
          return;
        const selected = center();
        if (!selected) return;
        event.preventDefault();
        onPin?.(selected);
      };
      host.addEventListener('keydown', place);
      cleanup.push(() => host.removeEventListener('keydown', place));
    };
    const dispose = () => {
      if (lifecycle === 'disposed') return;
      const wasLoading = lifecycle === 'loading';
      lifecycle = 'disposed';
      clearTimeout(timeout);
      signal.removeEventListener('abort', dispose);
      for (const release of cleanup.reverse()) release();
      if (wasLoading) reject(new DOMException('Map closed.', 'AbortError'));
    };
    const fail = (error: Error) => {
      if (lifecycle === 'disposed') return;
      if (lifecycle === 'ready') onError(error);
      else reject(error);
      dispose();
    };
    const complete = (handle: LocationMapHandle) => {
      if (lifecycle !== 'loading') return;
      lifecycle = 'ready';
      clearTimeout(timeout);
      resolve(handle);
    };
    const timeout = window.setTimeout(
      () =>
        fail(
          new Error(
            `The ${mode === '3d' ? '3D ' : ''}map took too long to load. Try again.`,
          ),
        ),
      20000,
    );
    if (signal.aborted) {
      dispose();
      return;
    }
    signal.addEventListener('abort', dispose, { once: true });
    cleanup.push(watchGoogleMapsFailure(fail));
    void loadGoogleMaps(configUrl)
      .then(async (google) => {
        if (lifecycle === 'disposed') return;
        if (mode === '2d') {
          const [{ Map }, { AdvancedMarkerElement }] = await Promise.all([
            google.importLibrary('maps'),
            google.importLibrary('marker'),
          ]);
          if (isDisposed()) return;
          const canvas = document.createElement('div');
          canvas.className = 'studio-location-map-canvas';
          const describeMap = (type: LocationMapType) =>
            canvas.setAttribute(
              'aria-label',
              type === 'satellite' ? '2D satellite map' : '2D street map',
            );
          describeMap(mapType);
          host.replaceChildren(canvas);
          cleanup.push(() => canvas.remove());
          const map = new Map(canvas, {
            center: point,
            zoom: 17,
            mapId: googleMapsMapId(),
            mapTypeId: mapType,
            tilt: 0,
            heading: 0,
            tiltInteractionEnabled: false,
            headingInteractionEnabled: false,
            gestureHandling: 'cooperative',
            // Zoom sits at the top right so Recenter keeps the bottom right to itself.
            cameraControl: false,
            zoomControl: true,
            zoomControlOptions: { position: controlPosition('RIGHT_TOP') },
            mapTypeControl: false,
            rotateControl: false,
            streetViewControl: false,
            fullscreenControl: false,
            clickableIcons: false,
            keyboardShortcuts: true,
          });
          const marker = new AdvancedMarkerElement({
            map,
            position: point,
            title: 'Precise location',
          });
          cleanup.push(() => {
            marker.map = null;
          });
          let animationFrame: number | null = null;
          const stopCamera = () => {
            if (animationFrame !== null) cancelAnimationFrame(animationFrame);
            animationFrame = null;
          };
          watchCameraInput(stopCamera);
          watchPinKeyboard(() => readMapPoint(map.getCenter()));
          const handle: LocationMapHandle = {
            mode: '2d',
            setPinMode,
            setMapType: (type) => {
              if (lifecycle === 'disposed') return;
              map.setMapTypeId(type);
              map.setTilt(0);
              describeMap(type);
            },
            setPoint: (selected) => {
              if (lifecycle !== 'disposed') marker.position = selected;
            },
            recenter: (selected) => {
              if (lifecycle === 'disposed') return;
              stopCamera();
              const center = readMapPoint(map.getCenter());
              const zoom = finiteCameraValue(map.getZoom(), 17);
              const targetZoom = Math.max(19, zoom);
              const duration = recenterDuration(center, selected);
              if (!center || duration === 0) {
                map.moveCamera({
                  center: selected,
                  zoom: targetZoom,
                  tilt: 0,
                  heading: 0,
                });
                return;
              }
              const longitudeDelta =
                ((selected.lng - center.lng + 540) % 360) - 180;
              const startedAt = performance.now();
              const advance = (now: number) => {
                const progress = Math.max(
                  0,
                  Math.min(1, (now - startedAt) / duration),
                );
                const eased = progress * progress * (3 - 2 * progress);
                map.moveCamera({
                  center:
                    progress === 1
                      ? selected
                      : {
                          lat: center.lat + (selected.lat - center.lat) * eased,
                          lng:
                            ((center.lng + longitudeDelta * eased + 540) %
                              360) -
                            180,
                        },
                  zoom: zoom + (targetZoom - zoom) * eased,
                  tilt: 0,
                  heading: 0,
                });
                animationFrame =
                  progress < 1 ? requestAnimationFrame(advance) : null;
              };
              animationFrame = requestAnimationFrame(advance);
            },
            dispose,
          };
          const click = map.addListener('click', (event) => {
            if (lifecycle !== 'ready' || !pinMode) return;
            const selected = readMapPoint(event.latLng);
            if (!selected) return;
            stopCamera();
            onPin?.(selected);
          });
          const tiles = map.addListener('tilesloaded', () => complete(handle));
          cleanup.push(() => {
            click.remove();
            tiles.remove();
          });
        } else {
          const { Map3DElement, Marker3DElement } =
            await google.importLibrary('maps3d');
          if (isDisposed()) return;
          const map = new Map3DElement({
            center: point,
            range: 10000,
            tilt: 0,
            heading: 0,
            minTilt: 0,
            maxTilt: 80,
            mode: 'SATELLITE',
            gestureHandling: 'GREEDY',
            defaultUIHidden: true,
            description: '3D satellite map',
          });
          map.className = 'studio-location-map-canvas';
          map.setAttribute('aria-label', '3D satellite map');
          cleanup.push(() => map.remove());
          const marker = new Marker3DElement({
            position: point,
            label: 'Precise location',
            altitudeMode: 'RELATIVE_TO_MESH',
            collisionBehavior: 'REQUIRED',
            drawsWhenOccluded: true,
          });
          cleanup.push(() => marker.remove());
          const stopCamera = () => map.stopCameraAnimation();
          watchCameraInput(stopCamera);
          watchPinKeyboard(() => readMapPoint(map.center));
          const handle: LocationMapHandle = {
            mode: '3d',
            setPinMode,
            setMapType: () => {},
            adjustCamera: (action) => {
              if (lifecycle !== 'ready') return;
              stopCamera();
              adjustMapCamera(map, action);
            },
            setPoint: (selected) => {
              if (lifecycle !== 'disposed') marker.position = selected;
            },
            recenter: (selected) => {
              if (lifecycle !== 'ready') return;
              stopCamera();
              centerMapOnSurface(
                map,
                selected,
                {
                  range: Math.min(
                    200,
                    Math.max(1, finiteCameraValue(map.range, 200)),
                  ),
                  tilt: finiteCameraValue(map.tilt, 60),
                  heading: finiteCameraValue(map.heading, 0),
                },
                recenterDuration(readMapPoint(map.center), selected),
              );
            },
            dispose,
          };
          const click = (event: Event) => {
            event.preventDefault();
            if (lifecycle !== 'ready' || !pinMode) return;
            const selected = readMapPoint(
              'position' in event ? event.position : null,
            );
            if (!selected) return;
            stopCamera();
            onPin?.(selected);
          };
          const failed = () =>
            fail(new Error('The 3D map could not load. Try again or use 2D.'));
          let positioning: 'initial' | 'surface' = 'initial';
          const steady = (event: Event) => {
            if (
              lifecycle === 'disposed' ||
              !('isSteady' in event) ||
              event.isSteady !== true
            )
              return;
            if (positioning === 'surface') complete(handle);
            else {
              positioning = 'surface';
              centerMapOnSurface(map, point);
            }
          };
          map.addEventListener('gmp-click', click);
          map.addEventListener('gmp-error', failed);
          map.addEventListener('gmp-steadychange', steady);
          cleanup.push(() => {
            map.removeEventListener('gmp-click', click);
            map.removeEventListener('gmp-error', failed);
            map.removeEventListener('gmp-steadychange', steady);
          });
          map.appendChild(marker);
          host.replaceChildren(map);
        }
      })
      .catch((cause: unknown) =>
        fail(
          cause instanceof Error
            ? cause
            : new Error('Google Maps could not start.'),
        ),
      );
  });
}
