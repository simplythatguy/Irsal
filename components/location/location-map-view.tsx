'use client';
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  LocateFixed,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  locationMap3DCountry,
  type Map3DCountry,
  type MapPoint,
} from '@/lib/google-maps-client';
import {
  createLocationMap,
  type LocationCameraAction,
  type LocationMapHandle,
  type LocationMapMode,
  type LocationMapType,
} from '@/lib/location-map';
import './location-map-view.css';

export type LocationMapStatus =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'error'; message: string };
type CameraControl = {
  label: string;
  Icon: LucideIcon;
  action: LocationCameraAction;
};
const panControls: CameraControl[] = [
  {
    label: 'Move map left',
    Icon: ArrowLeft,
    action: { kind: 'pan', direction: 'left' },
  },
  {
    label: 'Move map up',
    Icon: ArrowUp,
    action: { kind: 'pan', direction: 'up' },
  },
  {
    label: 'Move map down',
    Icon: ArrowDown,
    action: { kind: 'pan', direction: 'down' },
  },
  {
    label: 'Move map right',
    Icon: ArrowRight,
    action: { kind: 'pan', direction: 'right' },
  },
];
const cameraGroups: { label: string; controls: CameraControl[] }[] = [
  {
    label: 'Zoom',
    controls: [
      {
        label: 'Zoom out',
        Icon: ZoomOut,
        action: { kind: 'zoom', direction: 'out' },
      },
      {
        label: 'Zoom in',
        Icon: ZoomIn,
        action: { kind: 'zoom', direction: 'in' },
      },
    ],
  },
  {
    label: 'Rotate',
    controls: [
      {
        label: 'Rotate left',
        Icon: RotateCcw,
        action: { kind: 'rotate', direction: 'left' },
      },
      {
        label: 'Rotate right',
        Icon: RotateCw,
        action: { kind: 'rotate', direction: 'right' },
      },
    ],
  },
  {
    label: 'Tilt',
    controls: [
      {
        label: 'Tilt down',
        Icon: ChevronDown,
        action: { kind: 'tilt', direction: 'down' },
      },
      {
        label: 'Tilt up',
        Icon: ChevronUp,
        action: { kind: 'tilt', direction: 'up' },
      },
    ],
  },
];

export type LocationMap = {
  /** The callback ref for the element the map draws into. */
  host: (element: HTMLDivElement | null) => void;
  point: MapPoint;
  mapType: LocationMapType;
  mode: LocationMapMode;
  available3D: boolean;
  status: LocationMapStatus;
  /** Only a map with a pin handler takes Pin mode and keyboard pin placement. */
  pinnable: boolean;
  setMapType: (type: LocationMapType) => void;
  select3D: () => void;
  retry: () => void;
  recenter: (point: MapPoint) => void;
  adjustCamera: (action: LocationCameraAction) => void;
};

type MapView = { kind: '2d' } | { kind: '3d'; point: MapPoint };
type MapCountry =
  | { kind: 'checking' | 'unavailable'; point: MapPoint | null }
  | { kind: 'eligible'; point: MapPoint; country: Map3DCountry };

function samePoint(left: MapPoint, right: MapPoint | null) {
  return left.lat === right?.lat && left.lng === right?.lng;
}

type LocationMapOptions = {
  point: MapPoint | null;
  origin: MapPoint | null;
  pinMode?: boolean;
  /** Receives map clicks and Enter while Pin mode is on and the map is ready. */
  onPin?: (point: MapPoint) => void;
  onReload?: () => void;
  configUrl?: string;
};

/**
 * Country eligibility and a 3D choice belong to one exact point. Country reads do not
 * block 2D or rerun on view changes. `onReload` disarms Pin mode on view changes/failure.
 */
export function useLocationMap(
  options: LocationMapOptions & { point: MapPoint },
): LocationMap;
export function useLocationMap(options: LocationMapOptions): LocationMap | null;
export function useLocationMap({
  point,
  origin,
  pinMode = false,
  onPin,
  onReload,
  configUrl,
}: LocationMapOptions): LocationMap | null {
  const [mapType, setMapType] = useState<LocationMapType>('roadmap');
  const [view, setView] = useState<MapView>({ kind: '2d' });
  const [country, setCountry] = useState<MapCountry>({
    kind: 'checking',
    point,
  });
  const [countryAttempt, setCountryAttempt] = useState(0);
  const [status, setStatus] = useState<LocationMapStatus>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const handle = useRef<LocationMapHandle | null>(null);
  const pointRef = useRef(point);
  const mapTypeRef = useRef(mapType);
  const pinModeRef = useRef(pinMode);
  const pinnable = !!onPin;
  if (point ? !samePoint(point, country.point) : country.point !== null) {
    setCountry({ kind: 'checking', point });
    setView({ kind: '2d' });
  }
  const available3D =
    country.kind === 'eligible' && samePoint(country.point, point);
  const mode =
    view.kind === '3d' && available3D && samePoint(view.point, point)
      ? '3d'
      : '2d';
  useEffect(() => {
    pointRef.current = point;
  }, [point]);
  useEffect(() => {
    pinModeRef.current = pinMode;
    handle.current?.setPinMode(pinMode);
  }, [pinMode]);
  useEffect(() => {
    mapTypeRef.current = mapType;
    handle.current?.setMapType(mapType);
  }, [mapType]);
  const reload = useEffectEvent(() => onReload?.());
  const pin = useEffectEvent((selected: MapPoint) => {
    if (status.kind === 'ready') onPin?.(selected);
  });
  const originLat = origin?.lat;
  const originLng = origin?.lng;
  const pointLat = point?.lat;
  const pointLng = point?.lng;
  useEffect(() => {
    if (!element || pointLat === undefined || pointLng === undefined) return;
    const controller = new AbortController();
    const selected = { lat: pointLat, lng: pointLng };
    void locationMap3DCountry({
      point: selected,
      signal: controller.signal,
      configUrl,
    }).then(
      (found) => {
        if (!controller.signal.aborted)
          setCountry(
            found
              ? { kind: 'eligible', point: selected, country: found }
              : { kind: 'unavailable', point: selected },
          );
      },
      () => {
        if (!controller.signal.aborted)
          setCountry({ kind: 'unavailable', point: selected });
      },
    );
    return () => controller.abort();
  }, [element, pointLat, pointLng, countryAttempt, configUrl]);
  useEffect(() => {
    if (!element) return;
    const controller = new AbortController();
    let ownedMap: LocationMapHandle | null = null;
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      reload();
      setStatus({ kind: 'loading' });
    });
    const selected = pointRef.current;
    if (!selected) return () => controller.abort();
    void createLocationMap({
      host: element,
      point: selected,
      mode,
      mapType: mapTypeRef.current,
      signal: controller.signal,
      onPin: pinnable ? pin : undefined,
      configUrl,
      onError: (cause) => {
        if (controller.signal.aborted) return;
        reload();
        handle.current = null;
        setStatus({ kind: 'error', message: cause.message });
      },
    })
      .then((created) => {
        if (controller.signal.aborted || !pointRef.current) {
          created.dispose();
          return;
        }
        ownedMap = created;
        handle.current = created;
        created.setPinMode(pinModeRef.current);
        created.setMapType(mapTypeRef.current);
        const latest = pointRef.current;
        created.setPoint(latest);
        if (latest.lat !== selected.lat || latest.lng !== selected.lng)
          created.recenter(latest);
        setStatus({ kind: 'ready' });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setStatus({
          kind: 'error',
          message:
            cause instanceof Error
              ? cause.message
              : 'Google Maps could not start.',
        });
      });
    return () => {
      controller.abort();
      if (handle.current === ownedMap) handle.current = null;
    };
  }, [element, mode, attempt, originLat, originLng, pinnable, configUrl]);
  useEffect(() => {
    if (pointLat !== undefined && pointLng !== undefined)
      handle.current?.setPoint({ lat: pointLat, lng: pointLng });
  }, [pointLat, pointLng]);
  if (!point) return null;
  return {
    host: setElement,
    point,
    mapType,
    mode,
    available3D,
    status,
    pinnable,
    setMapType: (type) => {
      handle.current?.setPinMode(false);
      onReload?.();
      setMapType(type);
      setView({ kind: '2d' });
    },
    select3D: () => {
      if (available3D) setView({ kind: '3d', point });
    },
    retry: () => {
      onReload?.();
      setStatus({ kind: 'loading' });
      setAttempt((value) => value + 1);
      if (!available3D) setCountryAttempt((value) => value + 1);
    },
    recenter: (selected) => handle.current?.recenter(selected),
    adjustCamera: (action) => {
      const current = handle.current;
      if (status.kind === 'ready' && mode === '3d' && current?.mode === '3d')
        current.adjustCamera(action);
    },
  };
}

/**
 * The map with its Map/Satellite choice on its top-left corner, and its actions with Recenter
 * on its bottom-right. Studio's picker and the
 * public event page draw the same view, with optional 3D for a verified US/CA point.
 */
export function LocationMapView({
  map,
  label = 'Location map',
  disabled = false,
  pinMode = false,
  actions,
}: {
  map: LocationMap;
  label?: string;
  disabled?: boolean;
  pinMode?: boolean;
  /** The map's own actions, such as Pin mode, beside Recenter on its bottom-right corner. */
  actions?: ReactNode;
}) {
  const pinKeyboardHint = useId();
  const { host, mapType, mode, status, pinnable, available3D } = map;
  function moveCamera(action: LocationCameraAction) {
    if (!disabled) map.adjustCamera(action);
  }
  function cameraButton({ label, Icon, action }: CameraControl) {
    return (
      <Tooltip key={label}>
        <TooltipTrigger
          data-slot="button"
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="studio-location-camera-button"
              aria-label={label}
              disabled={disabled || status.kind !== 'ready'}
              onClick={() => moveCamera(action)}
            />
          }
        >
          <Icon size={16} />
        </TooltipTrigger>
        <TooltipContent role="tooltip" className="location-map-tip">
          {label}
        </TooltipContent>
      </Tooltip>
    );
  }
  return (
    <>
      <div className="studio-location-map-wrap">
        <div className="studio-location-map-toolbar">
          <fieldset
            className="studio-location-view-options"
            aria-label="Map imagery"
          >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={mode === '2d' && mapType === 'roadmap'}
              disabled={disabled}
              onClick={() => map.setMapType('roadmap')}
            >
              Map
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={mode === '2d' && mapType === 'satellite'}
              disabled={disabled}
              onClick={() => map.setMapType('satellite')}
            >
              Satellite
            </Button>
            {available3D && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={mode === '3d'}
                disabled={disabled}
                onClick={() => map.select3D()}
              >
                3D
              </Button>
            )}
          </fieldset>
        </div>
        <div className="studio-location-map-navigation">
          {mode === '3d' && (
            <fieldset
              className="studio-location-camera-controls"
              aria-label="3D map controls"
            >
              <fieldset
                className="studio-location-pan-controls"
                aria-label="Move map"
              >
                {panControls.map(cameraButton)}
              </fieldset>
              <div className="studio-location-camera-adjustments">
                {cameraGroups.map((group) => (
                  <fieldset key={group.label} aria-label={group.label}>
                    {group.controls.map(cameraButton)}
                  </fieldset>
                ))}
              </div>
            </fieldset>
          )}
          <div className="studio-location-map-actions">
            {actions}
            <Tooltip>
              <TooltipTrigger
                data-slot="button"
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="studio-location-recenter"
                    aria-label="Recenter to pin"
                    disabled={disabled || status.kind !== 'ready'}
                    onClick={() => map.recenter(map.point)}
                  />
                }
              >
                <LocateFixed size={16} />
                Recenter
              </TooltipTrigger>
              <TooltipContent role="tooltip" className="location-map-tip">
                Return to the selected pin
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
        {/* oxlint-disable jsx-a11y/no-noninteractive-tabindex -- The map application handles Enter for keyboard pin placement. */}
        <div
          ref={host}
          className="studio-location-map"
          aria-busy={status.kind === 'loading'}
          role="application"
          aria-label={label}
          aria-describedby={pinMode ? pinKeyboardHint : undefined}
          tabIndex={pinMode && !disabled && status.kind === 'ready' ? 0 : -1}
        />
        {/* oxlint-enable jsx-a11y/no-noninteractive-tabindex */}
        {pinnable && (
          <span id={pinKeyboardHint} className="sr-only">
            Press Enter to place the pin at the map centre.
          </span>
        )}

        {status.kind === 'loading' && (
          <div className="studio-location-map-status" aria-live="polite">
            <LoaderCircle className="animate-spin" aria-label="Loading map" />
          </div>
        )}
        {status.kind === 'error' && (
          <div className="studio-location-map-status" role="alert">
            <p>{status.message}</p>
            <div className="studio-location-map-recovery">
              <Button
                variant="outline"
                disabled={disabled}
                onClick={() => map.retry()}
              >
                Try again
              </Button>
              {mode === '3d' && (
                <Button
                  variant="outline"
                  disabled={disabled}
                  onClick={() => map.setMapType(mapType)}
                >
                  Use 2D
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
