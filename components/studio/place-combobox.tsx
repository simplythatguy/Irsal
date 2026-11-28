'use client';
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- A combobox with rich options (name and address): native select/datalist cannot hold them. Focus stays in the input, which moves aria-activedescendant and picks with Enter, so options take no focus or key handlers of their own. */
import { useEffect, useId, useRef, useState } from 'react';
import { Bookmark, LoaderCircle, MapPin } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { SavedPin } from '@/lib/event-workspace';
import { startPlaceSession, suggestPlaces, type PlaceSession, type PlaceSuggestion } from '@/lib/google-maps-client';
import { useCachedRead } from '@/hooks/use-cached-read';
import type { StudioLocation } from './location-picker';

type Option =
  | { kind: 'saved'; key: string; name: string; detail: string; pin: SavedPin }
  | { kind: 'google'; key: string; name: string; detail: string; suggestion: PlaceSuggestion };

/**
 * The place field: what the organizer types is the venue, and suggestions appear under it as
 * they type, saved places first. Choosing one fills the name, the address and the pin.
 */
export function PlaceCombobox({
  value,
  pinned,
  disabled,
  searchable,
  focusField,
  organizationId,
  onType,
  onPick,
}: {
  value: string;
  /** The venue already has its exact spot, so no suggestions are fetched until it changes. */
  pinned: boolean;
  disabled: boolean;
  /** Google Maps is connected; without it the field is a plain venue field. */
  searchable: boolean;
  focusField: boolean;
  organizationId: string;
  onType: (text: string) => void;
  onPick: (name: string, location: StudioLocation) => void;
}) {
  const listId = useId();
  const field = useRef<HTMLInputElement>(null);
  const session = useRef<PlaceSession | null>(null);
  const request = useRef(0);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // Suggestions wait for the organizer's own typing; an existing venue name is not a search.
  const [typed, setTyped] = useState(false);
  // Suggestions belong to the text they answered, so stale ones never show for newer text.
  const [answered, setAnswered] = useState<{ query: string; items: PlaceSuggestion[] }>({ query: '', items: [] });
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(-1);
  const pins = useCachedRead<{ pins: SavedPin[] }>(
    '/api/saved-pins?organizationId=' + encodeURIComponent(organizationId),
    searchable && !!organizationId,
  );
  const query = value.trim();
  const wanted = searchable && focused && typed && !pinned && query.length >= 2;

  useEffect(() => {
    if (focusField) field.current?.focus();
  }, [focusField]);

  useEffect(() => {
    const version = ++request.current;
    if (!wanted) return;
    const timer = window.setTimeout(async () => {
      try {
        session.current ??= await startPlaceSession();
        const found = await suggestPlaces(query, session.current);
        if (version !== request.current) return;
        setAnswered({ query, items: found.slice(0, 5) });
        setError('');
      } catch (cause) {
        if (version !== request.current) return;
        setAnswered({ query, items: [] });
        setError((cause as Error).message);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [wanted, query]);
  const suggestions = wanted && answered.query === query ? answered.items : [];
  const loading = wanted && answered.query !== query;

  const lower = query.toLowerCase();
  const saved: Option[] = searchable && typed && !pinned
    ? (pins.data?.pins ?? [])
        .filter((pin) => !lower || pin.label.toLowerCase().includes(lower) || pin.address.label.toLowerCase().includes(lower))
        .slice(0, 3)
        .map((pin) => ({ kind: 'saved', key: 'saved:' + pin.id, name: pin.label, detail: pin.address.label, pin }))
    : [];
  const options: Option[] = [
    ...saved,
    ...(wanted
      ? suggestions.map((suggestion, index): Option => ({
          kind: 'google',
          key: 'google:' + index + ':' + suggestion.name,
          name: suggestion.name,
          detail: suggestion.detail,
          suggestion,
        }))
      : []),
  ];
  const open = searchable && focused && !dismissed && !disabled && options.length > 0;
  const current = open && active >= 0 && active < options.length ? active : -1;

  async function pick(option: Option) {
    if (disabled || resolving) return;
    setError('');
    if (option.kind === 'saved') {
      const { pin } = option;
      onPick(pin.label, { savedPinId: pin.id, address: { ...pin.address, name: pin.label }, lat: pin.lat, lng: pin.lng });
    } else {
      setResolving(true);
      try {
        const place = await option.suggestion.resolve();
        onPick(place.name, {
          address: { label: place.label, lat: place.lat, lng: place.lng, placeId: place.placeId, name: place.name },
          lat: place.lat,
          lng: place.lng,
        });
      } catch (cause) {
        setError((cause as Error).message);
        return;
      } finally {
        setResolving(false);
      }
    }
    // The chosen place ends this Autocomplete session; the next search starts a new one.
    session.current = null;
    setTyped(false);
    setActive(-1);
  }

  return (
    <div className="studio-place-combobox" data-open={open || undefined}>
      <div className="studio-place-field">
        <MapPin className="studio-place-field-icon" size={16} aria-hidden="true" />
        <Input
          ref={field}
          role={searchable ? 'combobox' : undefined}
          aria-label="Place"
          aria-expanded={searchable ? open : undefined}
          aria-controls={searchable ? listId : undefined}
          aria-autocomplete={searchable ? 'list' : undefined}
          aria-activedescendant={current >= 0 ? listId + '-' + current : undefined}
          placeholder={searchable ? 'Search a venue or address' : 'Venue or address'}
          autoComplete="off"
          maxLength={300}
          value={value}
          disabled={disabled}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setActive(-1);
          }}
          onChange={(event) => {
            setTyped(true);
            setDismissed(false);
            setActive(-1);
            onType(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              if (!options.length) return;
              event.preventDefault();
              setDismissed(false);
              const step = event.key === 'ArrowDown' ? 1 : -1;
              const count = options.length;
              setActive((index) =>
                index < 0 ? (step > 0 ? 0 : count - 1) : (index + step + count) % count,
              );
            } else if (event.key === 'Enter') {
              // Enter picks a suggestion; it never submits the form around the sheet.
              event.preventDefault();
              if (current >= 0) void pick(options[current]!);
            } else if (event.key === 'Escape' && open) {
              event.preventDefault();
              event.stopPropagation();
              setDismissed(true);
              setActive(-1);
            }
          }}
        />
        {(loading || resolving) && (
          <LoaderCircle className="studio-place-field-busy animate-spin" size={16} aria-label="Finding places" />
        )}
      </div>
      {open && (
        <div className="studio-place-results">
          <div role="listbox" id={listId} aria-label="Places">
            {options.map((option, index) => (
              <div
                key={option.key}
                id={listId + '-' + index}
                role="option"
                aria-selected={index === current}
                data-kind={option.kind}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => void pick(option)}
              >
                {option.kind === 'saved' ? (
                  <Bookmark size={16} aria-hidden="true" />
                ) : (
                  <MapPin size={16} aria-hidden="true" />
                )}
                <span>
                  {option.name}
                  {option.detail && <small>{option.detail}</small>}
                </span>
              </div>
            ))}
          </div>
          {options.some((option) => option.kind === 'google') && (
            <p className="studio-place-attribution" translate="no">
              Google Maps
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="studio-location-error">
          {error}
        </p>
      )}
    </div>
  );
}
