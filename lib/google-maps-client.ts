import { api } from './client';

export type MapPoint = { lat: number; lng: number };
export type GooglePoint = {
  lat: number | (() => number);
  lng: number | (() => number);
};
export type MapsConfiguration = {
  available: boolean;
  key?: string;
  mode?: 'demo' | 'production';
  mapId?: string;
};
export type MapsListener = { remove(): void };
export type GoogleMapType = 'roadmap' | 'satellite';
export type Map2D = {
  setCenter(point: MapPoint): void;
  moveCamera(camera: {
    center: MapPoint;
    zoom: number;
    tilt: number;
    heading: number;
  }): void;
  setMapTypeId(type: GoogleMapType): void;
  setTilt(tilt: number): void;
  getCenter(): GooglePoint | undefined;
  getZoom(): number | undefined;
  addListener(name: 'tilesloaded', listener: () => void): MapsListener;
  addListener(
    name: 'click',
    listener: (event: { latLng?: GooglePoint | null }) => void,
  ): MapsListener;
};
type MapsLibrary = {
  Map: new (
    element: HTMLElement,
    options: {
      center: MapPoint;
      zoom: number;
      mapId: string;
      mapTypeId: GoogleMapType;
      tilt: number;
      heading: number;
      tiltInteractionEnabled: boolean;
      headingInteractionEnabled: boolean;
      gestureHandling: 'cooperative';
      cameraControl: boolean;
      zoomControl: boolean;
      zoomControlOptions: { position?: number };
      mapTypeControl: boolean;
      rotateControl: boolean;
      streetViewControl: boolean;
      fullscreenControl: boolean;
      clickableIcons: boolean;
      keyboardShortcuts: boolean;
    },
  ) => Map2D;
};
type MarkerLibrary = {
  AdvancedMarkerElement: new (options: {
    map: Map2D;
    position: MapPoint;
    title: string;
  }) => { position: MapPoint; map: Map2D | null };
};
type GroundMapCamera = {
  center: MapPoint & { altitude: number };
  altitudeMode: 'RELATIVE_TO_MESH';
  range: number;
  tilt: number;
  heading: number;
};
export type Map3D = HTMLElement & {
  center: GooglePoint | undefined;
  range: number | undefined;
  tilt: number | undefined;
  heading: number | undefined;
  stopCameraAnimation(): void;
  flyCameraTo(options: {
    endCamera: GroundMapCamera;
    durationMillis: number;
  }): void;
};
type Maps3DLibrary = {
  Map3DElement: new (options: {
    center: MapPoint;
    range: number;
    tilt: number;
    heading: number;
    mode: 'SATELLITE';
    gestureHandling: 'GREEDY';
    defaultUIHidden: boolean;
    minTilt: number;
    maxTilt: number;
    description: string;
  }) => Map3D;
  Marker3DElement: new (options: {
    position: MapPoint;
    label: string;
    altitudeMode: 'RELATIVE_TO_MESH';
    collisionBehavior: 'REQUIRED';
    drawsWhenOccluded: boolean;
  }) => HTMLElement & { position: MapPoint };
};
export type Map3DCountry = 'US' | 'CA';
export type GeocoderResponse = {
  results: {
    address_components: { types: string[]; short_name: string }[];
  }[];
};
type GeocodingLibrary = {
  Geocoder: new () => {
    geocode(request: { location: MapPoint }): Promise<GeocoderResponse>;
  };
};
type GooglePlace = {
  id: string;
  displayName?: string;
  formattedAddress?: string;
  location?: GooglePoint;
};
type GooglePlaceDetails = {
  displayName?: string | null;
  formattedAddress?: string | null;
  location?: GooglePoint | null;
  fetchFields(options: { fields: string[] }): Promise<unknown>;
};
type PlacePrediction = {
  placeId: string;
  text: { text: string };
  mainText?: { text: string } | null;
  secondaryText?: { text: string } | null;
  toPlace(): GooglePlaceDetails;
};
/** One Autocomplete session: suggestions and the details of the chosen one bill as one. */
export type PlaceSession = object;
type PlacesLibrary = {
  Place: {
    searchByText(options: {
      textQuery: string;
      fields: string[];
      maxResultCount: number;
    }): Promise<{ places: GooglePlace[] }>;
  };
  AutocompleteSessionToken: new () => PlaceSession;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions(request: {
      input: string;
      sessionToken: PlaceSession;
    }): Promise<{ suggestions: { placePrediction?: PlacePrediction | null }[] }>;
  };
};
type GoogleMaps = {
  importLibrary(name: 'maps'): Promise<MapsLibrary>;
  importLibrary(name: 'marker'): Promise<MarkerLibrary>;
  importLibrary(name: 'maps3d'): Promise<Maps3DLibrary>;
  importLibrary(name: 'geocoding'): Promise<GeocodingLibrary>;
  importLibrary(name: 'places'): Promise<PlacesLibrary>;
};
type MapsWindow = Window & {
  google?: { maps?: GoogleMaps };
  __irsalMapsReady?: () => void;
  gm_authFailure?: () => void;
};
let loader: Promise<GoogleMaps> | undefined;
let mapId = 'DEMO_MAP_ID';

export function googleMapsMapId() {
  return mapId;
}

export function centerMapOnSurface(
  map: Map3D,
  point: MapPoint,
  camera: Pick<GroundMapCamera, 'range' | 'tilt' | 'heading'> = {
    range: 700,
    tilt: 60,
    heading: 0,
  },
  durationMillis = 0,
) {
  map.flyCameraTo({
    endCamera: {
      center: { ...point, altitude: 0 },
      altitudeMode: 'RELATIVE_TO_MESH',
      ...camera,
    },
    durationMillis,
  });
}

function withMapsDeadline<T>(
  operation: Promise<T>,
  message: string,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const release = () => {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      release();
      reject(new DOMException('Map closed.', 'AbortError'));
    };
    const timeout = setTimeout(() => {
      release();
      reject(new Error(message));
    }, 20000);
    signal?.addEventListener('abort', abort, { once: true });
    operation.then(resolve, reject).finally(release);
    if (signal?.aborted) abort();
  });
}

/** Country eligibility only, not a promise of photorealistic coverage. No persisted cache. */
export function locationMap3DCountry({
  point,
  signal,
  configUrl,
}: {
  point: MapPoint;
  signal: AbortSignal;
  configUrl?: string;
}): Promise<Map3DCountry | null> {
  const deadline = new AbortController();
  const lifetime = AbortSignal.any([signal, deadline.signal]);
  const resolveCountry = async () => {
    lifetime.throwIfAborted();
    const google = await loadGoogleMaps(configUrl);
    lifetime.throwIfAborted();
    const { Geocoder } = await google.importLibrary('geocoding');
    lifetime.throwIfAborted();
    const { results } = await new Geocoder().geocode({ location: point });
    lifetime.throwIfAborted();
    const countries = new Set(
      results.flatMap((result) =>
        result.address_components
          .filter((component) => component.types.includes('country'))
          .map((component) => component.short_name),
      ),
    );
    if (countries.size !== 1) return null;
    if (countries.has('US')) return 'US';
    if (countries.has('CA')) return 'CA';
    return null;
  };
  return withMapsDeadline(
    resolveCountry(),
    'The location country took too long to load.',
    lifetime,
  ).finally(() => deadline.abort());
}

const failureListeners = new Set<(error: Error) => void>();
let stopFailureWatch: (() => void) | undefined;

export function watchGoogleMapsFailure(listener: (error: Error) => void) {
  failureListeners.add(listener);
  if (!stopFailureWatch) {
    const target = window as MapsWindow;
    const previous = target.gm_authFailure;
    const report = () => {
      const error = new Error('Google Maps could not verify its connection.');
      for (const notify of failureListeners) notify(error);
      previous?.();
    };
    target.gm_authFailure = report;
    stopFailureWatch = () => {
      if (target.gm_authFailure === report) target.gm_authFailure = previous;
      stopFailureWatch = undefined;
    };
  }
  return () => {
    failureListeners.delete(listener);
    if (!failureListeners.size) stopFailureWatch?.();
  };
}

export function readMapPoint(position: unknown): MapPoint | null {
  if (
    !position ||
    typeof position !== 'object' ||
    !('lat' in position) ||
    !('lng' in position)
  )
    return null;
  const lat: unknown =
    typeof position.lat === 'function' ? position.lat() : position.lat;
  const lng: unknown =
    typeof position.lng === 'function' ? position.lng() : position.lng;
  return typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
    ? { lat, lng }
    : null;
}

/** Public pages read the same key without a session. */
export const PUBLIC_MAPS_CONFIG = '/api/maps/public-config';

/**
 * Loads only after opening Location. This browser key is deliberately restricted to Maps.
 * One page loads the SDK once, so the first caller's configuration route serves every map.
 */
export function loadGoogleMaps(
  configUrl = '/api/maps/config',
): Promise<GoogleMaps> {
  const target = window as MapsWindow;
  if (target.google?.maps?.importLibrary)
    return Promise.resolve(target.google.maps);
  if (loader) return loader;
  loader = withMapsDeadline(
    api<MapsConfiguration>(configUrl),
    'Google Maps took too long to connect. Try again.',
  )
    .then((configuration) => {
      const key = configuration.key?.trim();
      if (!configuration.available || !key)
        throw new Error('Google Maps is not connected.');
      mapId = configuration.mapId?.trim() || 'DEMO_MAP_ID';
      return new Promise<GoogleMaps>((resolve, reject) => {
        const script = document.createElement('script');
        let finished = false;
        const finish = (error?: Error) => {
          if (finished) return;
          finished = true;
          clearTimeout(timeout);
          delete target.__irsalMapsReady;
          stopWatching();
          if (error || !target.google?.maps) {
            script.remove();
            reject(error ?? new Error('Google Maps could not start.'));
          } else resolve(target.google.maps);
        };
        const timeout = window.setTimeout(
          () =>
            finish(new Error('Google Maps took too long to load. Try again.')),
          20000,
        );
        target.__irsalMapsReady = () => finish();
        const stopWatching = watchGoogleMapsFailure((error) => finish(error));
        const query = new URLSearchParams({
          key,
          v: 'weekly',
          loading: 'async',
          callback: '__irsalMapsReady',
          auth_referrer_policy: 'origin',
        });
        script.src = 'https://maps.googleapis.com/maps/api/js?' + query;
        script.async = true;
        // RSC refreshes can replace the layout's inline script nonce. The original
        // browser entry keeps the nonce accepted by this document's response CSP.
        script.nonce =
          document.querySelector<HTMLScriptElement>('script[src][nonce]')
            ?.nonce ??
          document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce ??
          '';
        script.referrerPolicy = 'strict-origin-when-cross-origin';
        script.onerror = () =>
          finish(
            new Error(
              'Google Maps could not load. Check your connection and try again.',
            ),
          );
        document.head.appendChild(script);
      });
    })
    .catch((error) => {
      loader = undefined;
      throw error;
    });
  return loader;
}

export async function searchMapPlaces(query: string) {
  const google = await loadGoogleMaps();
  const { Place } = await withMapsDeadline(
    google.importLibrary('places'),
    'Address search took too long to load. Try again.',
  );
  const { places } = await withMapsDeadline(
    Place.searchByText({
      textQuery: query.trim().slice(0, 300),
      fields: ['id', 'displayName', 'formattedAddress', 'location'],
      maxResultCount: 5,
    }),
    'Address search took too long. Try again.',
  );
  return places.flatMap((place) => {
    const point = readMapPoint(place.location);
    return point
      ? [
          {
            ...point,
            placeId: place.id,
            name:
              place.displayName ?? place.formattedAddress ?? 'Selected address',
            label:
              place.formattedAddress ?? place.displayName ?? 'Selected address',
          },
        ]
      : [];
  });
}

/** A place suggested while the organizer types: its name, its address and how to resolve it. */
export type PlaceSuggestion = {
  name: string;
  detail: string;
  resolve(): Promise<{ name: string; label: string; placeId: string } & MapPoint>;
};

async function placesLibrary() {
  const google = await loadGoogleMaps();
  return withMapsDeadline(
    google.importLibrary('places'),
    'Address search took too long to load. Try again.',
  );
}

export async function startPlaceSession(): Promise<PlaceSession> {
  const { AutocompleteSessionToken } = await placesLibrary();
  return new AutocompleteSessionToken();
}

/** Google Places Autocomplete (New) for what the organizer has typed so far. */
export async function suggestPlaces(input: string, session: PlaceSession): Promise<PlaceSuggestion[]> {
  const { AutocompleteSuggestion } = await placesLibrary();
  const { suggestions } = await withMapsDeadline(
    AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input: input.trim().slice(0, 300),
      sessionToken: session,
    }),
    'Place suggestions took too long. Try again.',
  );
  return suggestions.flatMap(({ placePrediction: prediction }) =>
    prediction
      ? [
          {
            name: prediction.mainText?.text || prediction.text.text,
            detail: prediction.secondaryText?.text ?? '',
            resolve: async () => {
              const place = prediction.toPlace();
              await withMapsDeadline(
                place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] }),
                'The place took too long to load. Try again.',
              );
              const point = readMapPoint(place.location);
              if (!point) throw new Error('That place has no map position. Choose another.');
              const name = place.displayName || prediction.mainText?.text || prediction.text.text;
              return { ...point, placeId: prediction.placeId, name, label: place.formattedAddress || name };
            },
          },
        ]
      : [],
  );
}
