'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  LoaderCircle,
  MapPin,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api } from '@/lib/client';
import {
  MAX_PIN_DISTANCE_METRES,
  pinDistanceMetres,
  type SavedPin,
  type Team,
} from '@/lib/event-workspace';
import { searchMapPlaces, type MapPoint } from '@/lib/google-maps-client';
import {
  LocationMapView,
  useLocationMap,
} from '@/components/location/location-map-view';
import { useCachedRead } from '@/hooks/use-cached-read';
import { useReadCache } from './read-cache';
import { SavedPinEditor } from './saved-pin-editor';
import { PlaceCombobox } from './place-combobox';

export type StudioLocation = {
  savedPinId?: string;
  address: { label: string; lat: number; lng: number; placeId?: string; name?: string };
  lat: number;
  lng: number;
};
type Props = {
  value: StudioLocation | null;
  organizationId: string;
  teamId?: string | null;
  teams?: Team[];
  disabled?: boolean;
  /** Focus the field when the picker mounts, as a sheet opened for the place does. */
  focusField?: boolean;
} & (
  | { onChange: (value: StudioLocation | null) => void; venue?: undefined; onPlace?: undefined }
  | {
      /** One field for the place: it holds the venue name and searches with it. Typing clears
       * the pin; choosing a result keeps the place's name and pins its address. */
      venue: string;
      onPlace: (venue: string, location: StudioLocation | null) => void;
      onChange?: undefined;
    }
);
export function LocationPicker({
  value,
  onChange,
  venue,
  onPlace,
  organizationId,
  teamId,
  teams = [],
  disabled = false,
  focusField = false,
}: Props) {
  const single = onPlace !== undefined;
  const [ownQuery, setQuery] = useState('');
  const query = single ? venue : ownQuery;
  /** A pin change keeps the venue name in the one-field form. */
  const emit = (location: StudioLocation | null, name = venue ?? '') =>
    single ? onPlace(name, location) : onChange(location);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<
    Awaited<ReturnType<typeof searchMapPlaces>>
  >([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [pinMode, setPinMode] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [editingPin, setEditingPin] = useState<SavedPin | null>(null);
  const [saveName, setSaveName] = useState('');
  const [saveScope, setSaveScope] = useState(teamId ?? 'organization');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const pinModeRef = useRef(false);
  const request = useRef(0);
  const alive = useRef(true);
  const cache = useReadCache();
  const pinUrl =
    '/api/saved-pins?organizationId=' + encodeURIComponent(organizationId);
  const pins = useCachedRead<{ pins: SavedPin[] }>(
    pinUrl,
    savedOpen && !!organizationId,
  );
  // Without a Maps key the venue text field is the whole location input.
  const maps = useCachedRead<{ available: boolean }>('/api/maps/config');
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  function choosePoint(point: MapPoint) {
    if (!value || disabled) return;
    if (pinDistanceMetres(value.address, point) > MAX_PIN_DISTANCE_METRES) {
      setError(
        'Choose a pin within 5 km of this address, or search for a closer address.',
      );
      return;
    }
    setError('');
    emit({ ...value, ...point });
  }
  function changePinMode(enabled: boolean) {
    pinModeRef.current = enabled;
    setPinMode(enabled);
    setError('');
  }
  const map = useLocationMap({
    point: value ? { lat: value.lat, lng: value.lng } : null,
    origin: value?.address ?? null,
    pinMode,
    onPin: (point) => {
      if (pinModeRef.current) choosePoint(point);
    },
    onReload: () => changePinMode(false),
  });
  async function search() {
    if (disabled || !query.trim() || searching) return;
    const version = ++request.current;
    setSearching(true);
    setError('');
    try {
      const found = await searchMapPlaces(query);
      if (alive.current && version === request.current) {
        setResults(found);
        setSearched(true);
      }
    } catch (cause) {
      if (alive.current && version === request.current)
        setError((cause as Error).message);
    } finally {
      if (alive.current && version === request.current) setSearching(false);
    }
  }
  function selectLocation(location: StudioLocation, name: string) {
    if (disabled) return;
    changePinMode(false);
    request.current++;
    setSearching(false);
    emit(location, name);
    setResults([]);
    setSearched(false);
    setError('');
    map?.recenter({ lat: location.lat, lng: location.lng });
  }
  const placeField = (searchable: boolean) =>
    single && (
      <PlaceCombobox
        value={venue}
        pinned={!!value}
        disabled={disabled}
        searchable={searchable}
        focusField={focusField}
        organizationId={organizationId}
        onType={(text) => {
          changePinMode(false);
          onPlace(text, null);
        }}
        onPick={(name, location) => selectLocation(location, name)}
      />
    );
  // Without a Maps key the one-field form is a plain venue field.
  if (maps.data?.available === false) return single ? placeField(false) : null;
  return (
    <section
      className="studio-location-picker"
      aria-label="Precise location"
      data-pin-mode={pinMode}
      data-single={single || undefined}
    >
      {single ? placeField(true) : (
      <div className="studio-location-search">
        {(
        <Input
          aria-label="Search venue or address"
          placeholder="Venue or address"
          maxLength={300}
          value={query}
          disabled={disabled}
          onChange={(event) => {
            setQuery(event.target.value);
            request.current++;
            setSearching(false);
            setResults([]);
            setSearched(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void search();
            }
          }}
        />
        )}
        <Tooltip>
          <TooltipTrigger
            data-slot="button"
            render={
              <Button
                variant="outline"
                size="icon"
                disabled={disabled || searching || !query.trim()}
                aria-label="Search address"
                onClick={() => void search()}
              />
            }
          >
            {searching ? <LoaderCircle className="animate-spin" /> : <Search />}
          </TooltipTrigger>
          <TooltipContent role="tooltip">Search address</TooltipContent>
        </Tooltip>
        <Popover open={savedOpen} onOpenChange={setSavedOpen}>
          <Tooltip>
            <TooltipTrigger
              data-slot="button"
              render={
                <PopoverTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Saved pins"
                      disabled={!organizationId || disabled}
                    />
                  }
                />
              }
            >
              <Bookmark />
            </TooltipTrigger>
            <TooltipContent role="tooltip">Saved pins</TooltipContent>
          </Tooltip>
          <PopoverContent className="studio-menu studio-saved-pins" align="end">
            <PopoverTitle>Saved pins</PopoverTitle>
            {pins.busy && !pins.data ? (
              <LoaderCircle
                className="animate-spin"
                aria-label="Loading saved pins"
              />
            ) : pins.error ? (
              <p role="alert">{pins.error}</p>
            ) : pins.data?.pins.length ? (
              <ul>
                {pins.data.pins.map((pin) => (
                  <li key={pin.id}>
                    <Button
                      variant="ghost"
                      className="studio-saved-pin-select"
                      disabled={disabled}
                      onClick={() => {
                        selectLocation(
                          {
                            savedPinId: pin.id,
                            address: pin.address,
                            lat: pin.lat,
                            lng: pin.lng,
                          },
                          pin.label,
                        );
                        setSavedOpen(false);
                      }}
                    >
                      <MapPin />
                      <span>
                        {pin.label}
                        <small>
                          {teams.find((item) => item.id === pin.teamId)?.name ??
                            'Organization'}
                        </small>
                      </span>
                    </Button>
                    <Tooltip>
                      <TooltipTrigger
                        data-slot="button"
                        render={
                          <Button
                            variant="ghost"
                            size="icon"
                            className="studio-saved-pin-edit"
                            aria-label={'Edit saved pin ' + pin.label}
                            disabled={disabled}
                            onClick={() => {
                              setSavedOpen(false);
                              setEditingPin(pin);
                            }}
                          />
                        }
                      >
                        <Settings2 size={16} />
                      </TooltipTrigger>
                      <TooltipContent role="tooltip">
                        Edit saved pin {pin.label}
                      </TooltipContent>
                    </Tooltip>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No saved pins yet.</p>
            )}
          </PopoverContent>
        </Popover>
      </div>
      )}
      {!single && searched && (
        <fieldset
          className="studio-location-results"
          aria-label="Address results"
        >
          {results.length ? (
            results.map((place) => (
              <Button
                variant="ghost"
                key={place.placeId}
                disabled={disabled}
                onClick={() =>
                  selectLocation(
                    {
                      address: {
                        label: place.label,
                        lat: place.lat,
                        lng: place.lng,
                        placeId: place.placeId,
                      },
                      lat: place.lat,
                      lng: place.lng,
                    },
                    place.name || place.label,
                  )
                }
              >
                <MapPin />
                <span>
                  {place.name}
                  <small>{place.label}</small>
                </span>
              </Button>
            ))
          ) : (
            <p>No addresses found. Try a nearby building or street.</p>
          )}
          <span className="studio-location-attribution">Google Maps</span>
        </fieldset>
      )}
      {value && (
        <>
          <div className="studio-location-address">
            {!single && <MapPin size={15} />}
            <span>{value.address.label}</span>
            {single ? (
              <Button
                variant="ghost"
                size="sm"
                className="studio-location-remove-pin"
                disabled={disabled}
                onClick={() => {
                  changePinMode(false);
                  emit(null);
                }}
              >
                Remove pin
              </Button>
            ) : (
            <Tooltip>
              <TooltipTrigger
                data-slot="button"
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove location"
                    disabled={disabled}
                    onClick={() => {
                      changePinMode(false);
                      emit(null);
                    }}
                  />
                }
              >
                <Trash2 size={15} />
              </TooltipTrigger>
              <TooltipContent role="tooltip">Remove location</TooltipContent>
            </Tooltip>
            )}
          </div>
          {map && (
            <LocationMapView
              map={map}
              disabled={disabled}
              pinMode={pinMode}
              actions={
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="studio-location-pin-mode"
                    aria-pressed={pinMode}
                    aria-description="Click or tap the map to move the pin while Pin mode is on. Keyboard: focus the map and press Enter to pin its centre."
                    disabled={disabled || map?.status.kind !== 'ready'}
                    onClick={() => changePinMode(!pinMode)}
                  >
                    <MapPin />
                    <span className="studio-location-action-label">Pin mode</span>
                  </Button>
                  <Tooltip>
                    <TooltipTrigger
                      data-slot="button"
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label="Save to saved places"
                          disabled={disabled || !organizationId}
                          onClick={() => {
                            setSaveName((single && venue.trim() ? venue : value.address.label.split(',')[0]).slice(0, 150));
                            setSaveScope(teamId ?? 'organization');
                            setSaveError('');
                            setSaveOpen(true);
                          }}
                        />
                      }
                    >
                      <Bookmark />
                    </TooltipTrigger>
                    <TooltipContent role="tooltip" className="location-map-tip">
                      Save to saved places
                    </TooltipContent>
                  </Tooltip>
                </>
              }
            />
          )}
          {/* The exact coordinates are for assistive technology; the map shows the pin. */}
          <output className="studio-location-coordinates sr-only">
            {value.lat.toFixed(6)}, {value.lng.toFixed(6)}
          </output>
        </>
      )}
      {error && (
        <p role="alert" className="studio-location-error">
          {error}
        </p>
      )}
      <Dialog
        open={saveOpen}
        onOpenChange={(open) => {
          if (!saving) setSaveOpen(open);
        }}
      >
        <DialogContent className="calm-dialog">
          <DialogHeader>
            <DialogTitle>Save precise pin</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (
                disabled ||
                !organizationId ||
                !value ||
                !saveName.trim() ||
                saving
              )
                return;
              setSaving(true);
              setSaveError('');
              try {
                await api<SavedPin>('/api/saved-pins', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...value,
                    organizationId,
                    teamId: saveScope === 'organization' ? null : saveScope,
                    label: saveName.trim(),
                  }),
                });
                cache.invalidate(pinUrl);
                if (alive.current) {
                  setSaveOpen(false);
                  void pins.load(true);
                }
              } catch (cause) {
                if (alive.current) setSaveError((cause as Error).message);
              } finally {
                if (alive.current) setSaving(false);
              }
            }}
          >
            <div className="studio-location-save-fields">
              <Label htmlFor="pin-name">Name</Label>
              <Input
                id="pin-name"
                value={saveName}
                onChange={(event) => setSaveName(event.target.value)}
                maxLength={150}
                disabled={saving || disabled}
              />
              <Label htmlFor="pin-scope">Save to</Label>
              <Select
                value={saveScope}
                onValueChange={(scope) => {
                  if (scope) setSaveScope(scope);
                }}
                disabled={saving || disabled}
              >
                <SelectTrigger id="pin-scope">
                  <SelectValue>
                    {saveScope === 'organization'
                      ? 'Organization'
                      : (teams.find((item) => item.id === saveScope)?.name ??
                        'Team')}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="organization">Organization</SelectItem>
                  {teams
                    .filter((item) => item.organizationId === organizationId)
                    .map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {saveError && (
              <p role="alert" className="studio-location-error">
                {saveError}
              </p>
            )}
            <div className="dialog-actions">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => setSaveOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={disabled || saving || !saveName.trim()}
              >
                {saving ? <LoaderCircle className="animate-spin" /> : <Check />}
                Save pin
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {editingPin && (
        <SavedPinEditor
          key={editingPin.id + ':' + editingPin.revision}
          pin={editingPin}
          teams={teams}
          onClose={() => setEditingPin(null)}
          onSaved={(pin) => {
            cache.invalidate(pinUrl);
            if (!alive.current) return;
            if (value?.savedPinId === editingPin.id)
              emit(
                pin
                  ? {
                      address: pin.address,
                      lat: pin.lat,
                      lng: pin.lng,
                      savedPinId: pin.id,
                    }
                  : { ...value, savedPinId: undefined },
              );
            setEditingPin(null);
            void pins.load(true);
          }}
        />
      )}
    </section>
  );
}
