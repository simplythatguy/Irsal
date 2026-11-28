'use client';
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- A combobox with grouped rich options: native select/datalist cannot hold thumbnails or groups. Focus stays in the input, which moves aria-activedescendant and opens with Enter, so options take no focus or key handlers of their own. */
import { createElement, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  Banknote,
  BarChart3,
  CalendarDays,
  ClipboardList,
  CornerDownLeft,
  FileText,
  Home,
  Inbox,
  Keyboard,
  Mail,
  MapPin,
  MessageCircle,
  Palette,
  Percent,
  Repeat,
  ScanLine,
  Search,
  Send,
  Settings,
  SlidersHorizontal,
  Ticket,
  UserPlus,
  Users,
  Image as ImageIcon,
  Archive,
  Building2,
  Link2,
  type LucideProps,
  X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useCachedRead } from '@/hooks/use-cached-read';
import type { EventGuests } from '@/lib/event-operations';
import { homeEvents } from '@/lib/studio-home';
import type { StudioNavigationDestination } from '@/lib/studio-navigation';
import {
  PALETTE_GROUP_TITLES,
  paletteSuggestions,
  paletteResults,
  type PaletteEntry,
  type PaletteGroup,
} from '@/lib/studio-palette';
import type { WorkspaceIndex } from '@/lib/workspace';
import { prefetchStudioDestination } from './navigation-prefetch';
import { useReadCache, useSessionImage } from './read-cache';

type Icon = ComponentType<LucideProps>;
const ICON_PREFIX: [string, Icon][] = [
  ['plan.overview', CalendarDays],
  ['plan', ClipboardList],
  ['chat', MessageCircle],
  ['canvas', ImageIcon],
  ['share', Send],
  ['guests.check-in', ScanLine],
  ['guests.readiness', ScanLine],
  ['guests.list', Users],
  ['guests.tickets', Ticket],
  ['guests.form.registration', Ticket],
  ['guests.orders', Banknote],
  ['guests.reports', BarChart3],
  ['monitoring.posts', BarChart3],
  ['guests.email', Mail],
  ['guests.form', FileText],
  ['guests', Users],
  ['manage.discounts', Percent],
  ['manage.series', Repeat],
  ['manage', SlidersHorizontal],
  ['invite', UserPlus],
  ['message', Mail],
  ['event.details', CalendarDays],
  ['event.branding', Palette],
  ['event.accounts', Link2],
  ['overview', Home],
  ['monitoring.contacts', Users],
  ['monitoring', Inbox],
  ['publishing', Inbox],
  ['settings.appearance', Palette],
  ['settings.keybinds', Keyboard],
  ['settings.archived', Archive],
  ['library.places', MapPin],
  ['organization', Building2],
  ['organizations', Building2],
  ['accounts', Link2],
];
function iconFor(destination?: StudioNavigationDestination): Icon {
  return (destination && ICON_PREFIX.find(([prefix]) => destination === prefix || destination.startsWith(prefix + '.'))?.[1]) || Settings;
}

function Thumb({ source }: { source: string | null }) {
  const image = useSessionImage(source ?? undefined);
  return (
    <span className="studio-palette-thumb" aria-hidden="true">
      {/* oxlint-disable-next-line next/no-img-element */}
      {image && <img src={image} alt="" decoding="async" />}
    </span>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase()).join('');
}

function LeadingMark({ entry }: { entry: PaletteEntry }) {
  if (entry.group === 'guests') return <span className="studio-palette-avatar" aria-hidden="true">{initials(entry.label)}</span>;
  if (entry.event && (entry.group === 'events' || entry.destination === 'plan.overview')) return <Thumb source={entry.event.thumbnail} />;
  return createElement(iconFor(entry.destination), { className: 'studio-palette-icon', size: 18, 'aria-hidden': true });
}

/** Icons, posters and initials share one centred slot, so every label starts on one edge. */
function Leading({ entry }: { entry: PaletteEntry }) {
  return (
    <span className="studio-palette-lead">
      <LeadingMark entry={entry} />
    </span>
  );
}

const GUEST_FILTER = { going: 'going', waitlist: 'waitlist', cancelled: 'going' } as const;

/**
 * One palette over every Studio screen. Empty, it lists recent places, the next events and the open
 * event's main tools; typed, it finds tools, guests of the open event, events and settings. Opening
 * only navigates.
 */
export function CommandPalette({
  open,
  onOpenChange,
  index,
  eventId,
  organizationId,
  teamId,
  places,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  index: WorkspaceIndex;
  eventId: string | null;
  organizationId: string | null;
  teamId: string | null;
  places: readonly string[];
}) {
  const cache = useReadCache();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [guestQuery, setGuestQuery] = useState('');
  const [activeKey, setActiveKey] = useState('');
  const [narrow] = useState(() => window.matchMedia('(max-width: 640px)').matches);
  const deferred = useDeferredValue(query);
  useEffect(() => {
    const timer = setTimeout(() => setGuestQuery(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const guestRead = useCachedRead<EventGuests>(
    '/api/events/' + encodeURIComponent(eventId ?? '') + '/guests?' + new URLSearchParams({ search: guestQuery }),
    open && !!eventId && guestQuery.length > 0,
  );
  const events = useMemo(() => homeEvents(index), [index]);
  const guests = useMemo(
    () => (guestQuery && guestQuery === deferred.trim() ? (guestRead.data?.guests ?? []).filter((guest) => guest.status !== 'cancelled') : []),
    [guestRead.data, guestQuery, deferred],
  );
  const context = { eventId, organizationId, teamId, events, guests };
  const entries = deferred.trim() ? paletteResults(deferred, context) : paletteSuggestions(places, context, window.location.hash);
  const active = entries.find((entry) => entry.key === activeKey) ?? entries[0];
  const optionId = (entry: PaletteEntry) => id + '-' + entry.key.replace(/[^\w-]/g, '_');

  const activeId = active ? optionId(active) : '';
  const activeHref = active?.href ?? '';
  useEffect(() => {
    if (!activeId) return;
    document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
    const controller = new AbortController();
    const timer = setTimeout(() => void prefetchStudioDestination(cache, activeHref, controller.signal).catch(() => {}), 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [activeId, activeHref, cache]);

  function choose(entry: PaletteEntry) {
    if (entry.guest && eventId) {
      const name = entry.guest.name;
      cache.rememberState('event-guests-context:' + eventId, {
        filter: entry.guest.checkedInAt ? 'checked-in' : GUEST_FILTER[entry.guest.status],
        search: name,
        committedSearch: name,
        cursor: '',
        previousPages: [],
      });
    }
    onOpenChange(false);
    setQuery('');
    if (window.location.hash !== entry.href) window.location.assign(entry.href);
  }

  function move(step: number) {
    if (!entries.length) return;
    const at = Math.max(0, entries.indexOf(active!));
    setActiveKey(entries[(at + step + entries.length) % entries.length].key);
  }

  const groups: { group: PaletteGroup; items: PaletteEntry[] }[] = [];
  for (const entry of entries) {
    const last = groups.at(-1);
    if (last?.group === entry.group) last.items.push(entry);
    else groups.push({ group: entry.group, items: [entry] });
  }
  const typed = !!deferred.trim();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setQuery('');
      }}
    >
      <DialogContent className="studio-palette" showCloseButton={false} initialFocus={input}>
        <DialogTitle className="sr-only">Search</DialogTitle>
        <div className="studio-palette-field">
          <Search size={18} aria-hidden="true" />
          <input
            ref={input}
            role="combobox"
            aria-label="Search events, guests, tools and settings"
            aria-expanded={entries.length > 0}
            aria-controls={id + '-list'}
            aria-autocomplete="list"
            aria-activedescendant={activeId || undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={narrow ? 'Search' : 'Search events, guests, tools and settings'}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveKey('');
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                move(event.key === 'ArrowDown' ? 1 : -1);
              } else if (event.key === 'Enter' && active) {
                event.preventDefault();
                choose(active);
              }
            }}
          />
          <button
            type="button"
            className="studio-palette-close"
            aria-label="Close search"
            onClick={() => {
              onOpenChange(false);
              setQuery('');
            }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div id={id + '-list'} role="listbox" aria-label={typed ? 'Results' : 'Suggestions'} className="studio-palette-list">
          {groups.map(({ group, items }) => (
            <div key={group} role="group" aria-labelledby={id + '-' + group}>
              <div id={id + '-' + group} className="studio-palette-heading" role="presentation">
                {PALETTE_GROUP_TITLES[group]}
              </div>
              {items.map((entry) => (
                <div
                  key={entry.key}
                  id={optionId(entry)}
                  role="option"
                  aria-selected={entry === active}
                  className="studio-palette-option"
                  data-prefetch-href={entry.href}
                  onPointerMove={() => entry !== active && setActiveKey(entry.key)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(entry)}
                >
                  <Leading entry={entry} />
                  <span className="studio-palette-label">{entry.label}</span>
                  {entry.detail && <span className="studio-palette-detail">{entry.detail}</span>}
                  {entry === active && <CornerDownLeft className="studio-palette-enter" size={14} aria-hidden="true" />}
                </div>
              ))}
            </div>
          ))}
        </div>
        {typed && !entries.length && (
          <output className="studio-palette-empty">{guestRead.busy ? 'Searching' : 'No results'}</output>
        )}
      </DialogContent>
    </Dialog>
  );
}
