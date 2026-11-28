'use client';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useHeldValue } from '@/hooks/use-held-value';
import {
  ArrowRight,
  Check,
  Download,
  List,
  ExternalLink,
  MoreHorizontal,
  ScanLine,
  Search,
  Send,
  Upload,
  UserPlus,
} from 'lucide-react';
import type { Campaign } from '@/lib/document';
import type { Profile } from '@/components/auth/account-request';
import { useCachedRead } from '@/hooks/use-cached-read';
import { useStudioLocation } from '@/hooks/use-studio-location';
import { studioGuestPanelSchema, studioNavigationHref, studioNavigationWithoutPanel } from '@/lib/studio-navigation';
import type { InvitationOverview } from '@/lib/event-messages';
import { api } from '@/lib/client';
import type { SavedAnswer, TicketingRecord } from '@/lib/event-ticketing';
import type { OrganizerRecord } from '@/lib/event-discovery';
import { eventSchedule } from '@/lib/event-schedule';
import { publicEventDate } from '@/lib/event-dates';
import {
  eventPageDetails,
  GUEST_STATUS_LABELS,
  GUEST_STATUSES,
  guestsCsv,
  parseGuestCsv,
  guestInputSchema,
  type EventGuests,
  type EventGuest,
  type GuestInput,
  type EventRegistration,
} from '@/lib/event-operations';
import { Button, buttonVariants } from '@/components/ui/button';
import { ValueRow } from '@/components/ui/value-row';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { useReadCache } from './read-cache';
import { useIsMobile } from '@/hooks/use-mobile';
import { useScreenMenu } from './screen-menu';
import { EventConfirmation } from './event-confirmation';
import { EventPageQr } from './event-page-qr';
import { LinkField } from './link-field';
import { ClimbingCount, ProgressTrack } from './climbing-count';
import { SuccessCheck } from '@/components/ui/success-check';
import { EventReadinessDialog } from './event-readiness';
import { EventCommunicationsDialog, EventEmailHistory } from './event-communications';
import styles from './event-guests.module.css';
import { RegistrationEditor } from './publish-review';
import { LoadingIndicator } from '@/components/loading-indicator';
import { loadEventOrders, loadEventTicketing } from './screen-modules';
const EventOrders = loadEventOrders.Screen;
const EventEngagement = lazy(() => import('./event-engagement').then((module) => ({ default: module.EventEngagement })));
const EventSessions = lazy(() => import('./event-sessions').then((module) => ({ default: module.EventSessions })));
const EventLinkEditor = lazy(() =>
  import('./event-link-editor').then((m) => ({ default: m.EventLinkEditor })),
);
const EventTicketing = loadEventTicketing.Screen;
/** A list this short is read at a glance; its search appears from this many guests. */
const SEARCH_FROM = 8;
const GuestScan = lazy(() => import('./guest-scan'));
import {
  EventPageHeader,
  EventEmpty,
  EventReadState,
  downloadEventFile,
} from './event-product-ui';

export type GuestsView =
  | 'guests'
  | 'orders'
  | 'tickets'
  | 'form'
  | 'check-in'
  | 'reports';
type Props = {
  campaign: Campaign;
  onDetails: () => void;
  onChat: () => void;
  /** Opens Invite, the lead action while the guest list is empty. */
  onInvite?: () => void;
  initialView?: GuestsView;
  onViewChange?: (view: GuestsView, previous: GuestsView) => void;
};
type GuestDraft = GuestInput & {
  id: string;
  revision?: number;
  checkedIn?: boolean;
  ticketName?: string;
  answers?: EventGuest['answers'];
  trackingSource?: string;
  orderId?: string | null;
  admissions?: EventGuest['admissions'];
  checkedInCount?: number;
  resetAdmissions?: boolean;
};
const emptyGuest = (): GuestDraft => ({
  id: crypto.randomUUID(),
  name: '',
  email: '',
  partySize: 1,
  status: 'going',
  notes: '',
});
export function EventGuestsScreen(props: Props) {
  return <EventGuestsContent key={props.campaign.id} {...props} />;
}

const MANAGE_VIEWS = ['orders', 'tickets', 'form', 'reports'] as const;
type LegacyManageView = (typeof MANAGE_VIEWS)[number];
export type ManageToolView = 'orders' | 'tickets' | 'questions' | 'page' | 'discounts' | 'reports';
const MANAGE_TITLES: Record<LegacyManageView, string> = {
  orders: 'Orders',
  tickets: 'Tickets',
  form: 'Event page',
  reports: 'Reports',
};
const isManageView = (view: GuestsView): view is LegacyManageView =>
  (MANAGE_VIEWS as readonly string[]).includes(view);

function EventGuestsContent({
  campaign,
  onDetails,
  onChat,
  onInvite,
  initialView,
  onViewChange,
}: Props) {
  const cache = useReadCache();
  const navigationLocation = useStudioLocation();
  const routedScan = navigationLocation.params.get('mode') === 'scan';
  const viewKey = 'event-guests-view:' + campaign.id;
  const [view, updateView] = useState<GuestsView>(() => {
    if (initialView) return initialView;
    if (routedScan) return 'check-in';
    const remembered = cache.peekState<GuestsView>(viewKey);
    return remembered && remembered !== 'check-in' ? remembered : 'guests';
  });
  function setView(next: GuestsView) {
    updateView(next);
    cache.rememberState(viewKey, next === 'check-in' ? 'guests' : next);
    onViewChange?.(next, view);
  }
  useEffect(() => {
    cache.rememberState(viewKey, view === 'check-in' ? 'guests' : view);
  }, [view, cache, viewKey]);
  const routeView = initialView ?? (routedScan ? 'check-in' : undefined);
  const [previousRouteView, setPreviousRouteView] = useState(routeView);
  if (routeView !== previousRouteView) {
    setPreviousRouteView(routeView);
    if (routeView) updateView(routeView);
    else if (view === 'check-in') updateView('guests');
  }
  if (campaign.revision === 0)
    return (
      <div className="event-product event-guests-page">
        <EventPageHeader title="Guests" />
        <EventEmpty
          title="Save this event first"
          action={
            <Button onClick={onChat}>
              Open Chat
              <ArrowRight size={15} />
            </Button>
          }
        >
          Send a brief in Chat to save the event and enable its guest list.
        </EventEmpty>
      </div>
    );
  if (isManageView(view))
    return (
      <div className="event-product event-guests-page">
        <EventPageHeader title={MANAGE_TITLES[view]}>
          <Button variant="outline" onClick={() => setView('guests')}>
            Back to guests
          </Button>
        </EventPageHeader>
        <EventGuestsTool campaign={campaign} view={view === 'form' ? 'page' : view} onDetails={onDetails} />
      </div>
    );
  return (
    <GuestDoor
      campaign={campaign}
      scan={view === 'check-in'}
      onScan={(scan) => setView(scan ? 'check-in' : 'guests')}
      onView={setView}
      onDetails={onDetails}
      onInvite={onInvite}
    />
  );
}

type GuestFilter =
  | 'going'
  | 'checked-in'
  | 'not-checked-in'
  | 'waitlist'
  | 'invited';
const GUEST_FILTERS: { id: GuestFilter; label: string }[] = [
  { id: 'going', label: 'Going' },
  { id: 'checked-in', label: 'Checked in' },
  { id: 'not-checked-in', label: 'Not yet' },
  { id: 'waitlist', label: 'Waitlist' },
  { id: 'invited', label: 'Invited' },
];
type GuestContext = {
  filter: GuestFilter;
  search: string;
  committedSearch: string;
  cursor: string;
  previousPages: string[];
};
const RECENT_MS = 2 * 60_000;
const downloadImportTemplate = () =>
  downloadEventFile(
    'Name,Email,Party size,Status,Notes\r\nAlex Example,alex@example.com,1,going,',
    'guest-import-template.csv',
    'text/csv;charset=utf-8',
  );
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toLocaleUpperCase())
    .join('') || '?';
const checkedInPeople = (guest: EventGuest) =>
  guest.checkedInAt ? guest.partySize : (guest.checkedInCount ?? 0);
function checkedInTime(value: string, now: number) {
  const at = Date.parse(value);
  if (now - at < RECENT_MS) return 'Now';
  const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(at);
  return new Date(at).toDateString() === new Date(now).toDateString()
    ? time
    : new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(at) +
        ', ' +
        time;
}
function guestState(guest: EventGuest, now: number) {
  if (guest.status === 'waitlist') return { text: 'Waitlist', tone: 'waitlist' };
  if (guest.status === 'cancelled') return { text: 'Cancelled', tone: 'muted' };
  const present = checkedInPeople(guest);
  if (present >= guest.partySize) {
    const at = guest.checkedInAt ?? guest.admissions?.map((a) => a.checkedInAt).filter(Boolean).sort().at(-1);
    return {
      text: at && now - Date.parse(at) < RECENT_MS ? 'Checked in · Now' : 'Checked in',
      tone: 'in',
    };
  }
  if (present > 0)
    return { text: `${present} of ${guest.partySize} checked in`, tone: 'in' };
  return { text: 'Going', tone: 'muted' };
}

function GuestDoor({
  campaign,
  scan,
  onScan,
  onView,
  onDetails,
  onInvite,
}: {
  campaign: Campaign;
  scan: boolean;
  onScan: (scan: boolean) => void;
  onView: (view: GuestsView) => void;
  onDetails: () => void;
  onInvite?: () => void;
}) {
  const cache = useReadCache(),
    base = '/api/events/' + campaign.id;
  const navigationLocation = useStudioLocation();
  const parsedPanel = studioGuestPanelSchema.safeParse(
    navigationLocation.params.get('panel') === 'guest-tools'
      ? navigationLocation.params.get('section')
      : null,
  );
  const routedPanel = parsedPanel.success ? parsedPanel.data : null;
  const [manualReadinessOpen, setReadinessOpen] = useState(false);
  const [scanTapped, setScanTapped] = useState(false);
  if (!scan && scanTapped) setScanTapped(false);
  const readinessOpen = routedPanel ? routedPanel === 'readiness' : manualReadinessOpen;
  function closePanel(setOpen?: (open: boolean) => void) {
    setOpen?.(false);
    if (routedPanel) window.location.hash = studioNavigationWithoutPanel(navigationLocation.hash);
  }
  const contextKey = 'event-guests-context:' + campaign.id;
  const [context] = useState(() => {
    const value = cache.peekState<GuestContext>(contextKey);
    return value && GUEST_FILTERS.some((item) => item.id === value.filter) ? value : null;
  });
  const [filter, setFilter] = useState<GuestFilter>(context?.filter ?? 'going'),
    [searching, setSearching] = useState(!!context?.search),
    [search, setSearch] = useState(context?.search ?? ''),
    [committedSearch, setCommittedSearch] = useState(context?.committedSearch ?? '');
  const [cursor, setCursor] = useState(context?.cursor ?? ''),
    [previousPages, setPreviousPages] = useState<string[]>(context?.previousPages ?? []);
  useEffect(() => {
    if (search === committedSearch) return;
    const timer = setTimeout(() => {
      setCommittedSearch(search);
      setCursor('');
      setPreviousPages([]);
    }, 250);
    return () => clearTimeout(timer);
  }, [search, committedSearch]);
  useEffect(() => {
    cache.rememberState(contextKey, { filter, search, committedSearch, cursor, previousPages });
  }, [cache, contextKey, filter, search, committedSearch, cursor, previousPages]);
  const listFilter = filter === 'invited' ? 'going' : filter;
  const query = new URLSearchParams({
    ...(committedSearch ? { search: committedSearch } : {}),
    status: listFilter,
    ...(cursor ? { cursor } : {}),
  }).toString();
  const read = useCachedRead<EventGuests>(base + '/guests?' + query);
  const invitations = useCachedRead<InvitationOverview>(base + '/invitations', !campaign.archived);
  const registration = useCachedRead<EventRegistration>(base + '/registration');
  const publicSlug = registration.data && registration.data.state !== 'draft' ? (registration.data.publicSlug ?? registration.data.slug) : null;
  const [knownSummary, setKnownSummary] = useState<EventGuests['summary'] | undefined>(read.data?.summary);
  if (read.data?.summary && read.data.summary !== knownSummary) setKnownSummary(read.data.summary);
  const summary = read.data?.summary ?? knownSummary;
  const invited = (invitations.data?.invited ?? []).filter((person) => person.status === 'pending');
  const counts: Record<GuestFilter, number> = {
    going: summary?.going ?? 0,
    'checked-in': summary?.checkedIn ?? 0,
    'not-checked-in': Math.max(0, (summary?.going ?? 0) - (summary?.checkedIn ?? 0)),
    waitlist: summary?.waitlist ?? 0,
    invited: invited.length,
  };
  const filters = GUEST_FILTERS.filter((item) => counts[item.id] > 0);
  const walkInKey = 'event-guests-add:' + campaign.id;
  useEffect(() => {
    cache.rememberState(walkInKey, null);
  }, [cache, walkInKey]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const [sheet, setSheet] = useState<{ guest: EventGuest; code?: string; admitted?: boolean } | null>(null),
    [held, setHeld] = useState(false),
    // The event page's walk-in row asks for the add-guest editor once on arrival.
    [editor, setEditor] = useState<GuestDraft | null>(() =>
      cache.peekState(walkInKey) && !campaign.archived ? emptyGuest() : null,
    ),
    [partyUndo, setPartyUndo] = useState<EventGuest | null>(null),
    [imported, setImported] = useState<ReturnType<typeof parseGuestCsv> | null>(null);
  const { value: shownEditor, session: editorSession } = useHeldValue(editor);
  const [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [toast, setToast] = useState(''),
    [announcement, setAnnouncement] = useState('');
  const lock = useRef(false),
    upload = useRef<HTMLInputElement>(null),
    searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!toast && !announcement) return;
    const timer = setTimeout(() => {
      setToast('');
      setAnnouncement('');
    }, 3200);
    return () => clearTimeout(timer);
  }, [toast, announcement]);
  // An admitted guest stays on screen for a beat with its tick and Undo, then the door is ready
  // again. The title stays "Guests" (the tick was the moment) and screen readers hear "Guest
  // checked in.". Tabbing into the card holds it; a new scan meanwhile simply replaces the sheet.
  useEffect(() => {
    if (!sheet?.admitted || held) return;
    const timer = setTimeout(() => {
      setSheet(null);
      setAnnouncement('Guest checked in.');
    }, 2000);
    return () => clearTimeout(timer);
  }, [sheet, held]);
  if (!sheet && held) setHeld(false);
  const locked = !!busy || !!campaign.archived;
  function refreshAfterWrite() {
    cache.invalidatePrefix(base + '/guests');
    cache.invalidate(base + '/registration');
    cache.invalidate(base + '/reports');
    cache.rememberState('event-reports-version', (cache.peekState<number>('event-reports-version') ?? 0) + 1);
    return read.load(true);
  }
  async function write<T>(label: string, path: string, method: string, body: unknown) {
    if (lock.current || campaign.archived) return null;
    lock.current = true;
    setBusy(label);
    setError('');
    try {
      const result = await api<T>(base + path, { method, body: JSON.stringify(body) });
      await refreshAfterWrite();
      return result;
    } catch (cause) {
      setError((cause as Error).message);
      return null;
    } finally {
      lock.current = false;
      setBusy('');
    }
  }
  async function checkInParty(guest: EventGuest) {
    const saved = await write<EventGuest>(guest.id, '/guests/' + guest.id, 'PUT', { ...guest, checkedIn: true });
    if (saved) setSheet({ guest: saved, admitted: true });
  }
  async function admission(guest: EventGuest, code: string, undo: boolean) {
    const saved = await write<EventGuest>('admission', '/check-in', 'POST', {
      code,
      revision: guest.revision,
      checkIn: !undo,
      undo,
    });
    if (!saved) return;
    if (undo) {
      setToast('');
      setSheet((current) => (current ? { ...current, guest: saved, admitted: false } : current));
      return;
    }
    const complete = saved.admission ? !!saved.admission.checkedInAt : checkedInPeople(saved) >= saved.partySize;
    setSheet((current) => (current ? { ...current, guest: saved, admitted: complete } : current));
  }
  async function undoParty(guest: EventGuest) {
    const saved = await write<EventGuest>(guest.id, '/guests/' + guest.id, 'PUT', {
      ...guest,
      checkedIn: false,
      resetAdmissions: true,
    });
    if (saved) {
      setPartyUndo(null);
      setToast('');
      setSheet((current) => (current ? { ...current, guest: saved, admitted: false } : current));
    }
  }
  async function promote(guest: EventGuest) {
    const saved = await write<EventGuest>(guest.id, '/guests/' + guest.id, 'PUT', { ...guest, status: 'going' });
    if (saved) {
      setSheet({ guest: saved });
      setToast('Moved to going.');
    }
  }
  async function lookup(code: string) {
    if (lock.current || campaign.archived) return false;
    lock.current = true;
    setBusy('lookup');
    setError('');
    try {
      const guest = await api<EventGuest>(base + '/check-in', {
        method: 'POST',
        body: JSON.stringify({ code, checkIn: false, undo: false }),
      });
      setSheet({ guest, code });
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      lock.current = false;
      setBusy('');
    }
  }
  async function exportGuests() {
    if (lock.current) return;
    lock.current = true;
    setBusy('export');
    setError('');
    try {
      let next = '';
      const rows: EventGuest[] = [];
      do {
        const result = await api<EventGuests>(base + '/guests' + (next ? '?cursor=' + next : ''));
        rows.push(...result.guests);
        next = result.nextCursor ?? '';
        if (rows.length > 100000) throw new Error('The guest list changed during export. Please try again.');
      } while (next);
      downloadEventFile(guestsCsv(rows), 'event-guests.csv', 'text/csv;charset=utf-8');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      lock.current = false;
      setBusy('');
    }
  }
  async function importFile(file: File) {
    setError('');
    try {
      if (file.size > 300000) throw new Error('Choose a CSV smaller than 300 KB.');
      setImported(parseGuestCsv(await file.text()));
    } catch (cause) {
      setError((cause as Error).message);
    }
  }
  const guests = read.data?.guests ?? [];
  const phone = useIsMobile(641);
  useScreenMenu(
    [
      { label: 'Import CSV', disabled: locked, onSelect: () => upload.current?.click() },
      { label: 'Export CSV', disabled: !summary?.total || locked, onSelect: () => void exportGuests() },
      { label: 'Import template', onSelect: downloadImportTemplate },
      { label: 'Check-in setup', onSelect: () => setReadinessOpen(true) },
    ],
    phone,
  );
  const doorBusy = (!!sheet && !sheet.admitted) || !!editor || !!partyUndo;
  const progress = counts.going > 0 && (scan || counts['checked-in'] > 0) && (
    <DoorProgress eventId={campaign.id} checkedIn={counts['checked-in']} going={counts.going} />
  );
  const modes = (
    <fieldset className={'ds-segmented ' + styles.modes} aria-label="Guests view">
      <button type="button" aria-label="List" aria-pressed={!scan} onClick={() => scan && onScan(false)}>
        <List size={16} aria-hidden="true" />
        <span className={styles.modeLabel} aria-hidden="true">List</span>
      </button>
      <button
        type="button"
        aria-label="Scan"
        aria-pressed={scan}
        onClick={() => {
          if (scan) return;
          setScanTapped(true);
          onScan(true);
        }}
      >
        <ScanLine size={16} aria-hidden="true" />
        <span className={styles.modeLabel} aria-hidden="true">Scan</span>
      </button>
    </fieldset>
  );
  return (
    <div className={'event-product event-guests-page ds-screen ' + styles.door}>
      <header className={'ds-screen-head ' + styles.heading}>
        <h1 className={styles.title}>
          <span data-hidden={!!toast || undefined}>Guests</span>
          <output className={styles.toast} aria-live="polite">
            {toast}
          </output>
        </h1>
        <output className="sr-only" aria-live="polite">
          {announcement}
        </output>
        <div className={styles.headingActions}>
          {/* List and Scan share one header: the same controls stay mounted in both. */}
          {publicSlug && <EventPageQr key={publicSlug} slug={publicSlug} />}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Add guest"
                  disabled={locked}
                  onClick={() => {
                    setError('');
                    setEditor(emptyGuest());
                  }}
                />
              }
            >
              <UserPlus size={18} />
            </TooltipTrigger>
            <TooltipContent>Add guest</TooltipContent>
          </Tooltip>
          {!phone && (
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={<DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More guest actions" />} />}
              >
                <MoreHorizontal size={18} />
              </TooltipTrigger>
              <TooltipContent>More guest actions</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={locked} onClick={() => upload.current?.click()}>
                <Upload size={15} />
                Import CSV
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!summary?.total || locked} onClick={() => void exportGuests()}>
                <Download size={15} />
                Export CSV
              </DropdownMenuItem>
              <DropdownMenuItem onClick={downloadImportTemplate}>
                Import template
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setReadinessOpen(true)}>Check-in setup</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          )}
          <span className={styles.headModes}>{modes}</span>
        </div>
      </header>
      <input
        ref={upload}
        type="file"
        accept=".csv,text/csv"
        className="sr-only"
        aria-label="Import guest CSV"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importFile(file);
          e.target.value = '';
        }}
      />
      {error && !editor && !imported && !sheet && (
        <div className="event-product-error" role="alert">
          {error}
        </div>
      )}
      {scan ? (
        <GuestScan
          progress={progress}
          startCamera={scanTapped}
          paused={doorBusy || busy === 'lookup' || !!campaign.archived}
          covered={!!sheet}
          onCode={lookup}
        />
      ) : (
        <>
          {progress}
          {(filters.length > 0 || searching || !read.data || !!summary?.total) && (
            <div className={styles.filterBar}>
              <fieldset className={'ds-filters ' + styles.filters} aria-label="Filter guests">
                {filters.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-pressed={filter === item.id}
                    onClick={() => {
                      setFilter(item.id);
                      setCursor('');
                      setPreviousPages([]);
                    }}
                  >
                    {item.label} <span className="ds-num">{counts[item.id]}</span>
                  </button>
                ))}
              </fieldset>
              {(searching || !read.data || (summary?.total ?? 0) >= SEARCH_FROM) && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Search guests"
                      aria-pressed={searching}
                      onClick={() => {
                        setSearching((open) => !open);
                        if (searching) setSearch('');
                        else requestAnimationFrame(() => searchInput.current?.focus());
                      }}
                    />
                  }
                >
                  <Search size={18} />
                </TooltipTrigger>
                <TooltipContent>Search guests</TooltipContent>
              </Tooltip>
              )}
            </div>
          )}
          {searching && (
            <label className={'event-search-field ' + styles.search}>
              <Search size={15} />
              <input
                ref={searchInput}
                aria-label="Find a guest"
                placeholder="Find a guest"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearch('');
                    setSearching(false);
                  }
                }}
              />
            </label>
          )}
          <EventReadState {...read} hasData={!!read.data} retry={() => void read.load(true)} />
          {filter === 'invited' ? (
            <ul className={styles.list} aria-label="Invited">
              {invited
                .filter((person) => !committedSearch || (person.name + ' ' + person.email).toLowerCase().includes(committedSearch.toLowerCase()))
                .map((person) => (
                  <li key={person.id} className={styles.row}>
                    <span className={styles.initials} aria-hidden="true">
                      {initials(person.name || person.email)}
                    </span>
                    <span className={styles.who}>
                      <strong className="ds-person-name">{person.name || person.email}</strong>
                      {person.name && <small className="event-guest-email ds-person-detail" title={person.email}>{person.email}</small>}
                    </span>
                    <span className={styles.state}>Invited</span>
                  </li>
                ))}
            </ul>
          ) : read.data && !guests.length ? (
            <EventEmpty
              title={committedSearch || summary?.total ? 'No guests match this view.' : 'No guests yet'}
              action={
                committedSearch || summary?.total ? undefined : (
                  <div className="event-product-empty-actions">
                    {onInvite && (
                      <Button disabled={locked} onClick={onInvite}>
                        <Send size={15} aria-hidden="true" />
                        Invite guests
                      </Button>
                    )}
                    <Button variant="ghost" disabled={locked} onClick={() => upload.current?.click()}>
                      <Upload size={15} aria-hidden="true" />
                      Import CSV
                    </Button>
                  </div>
                )
              }
            />
          ) : (
            <ul className={styles.list} aria-label={GUEST_FILTERS.find((item) => item.id === filter)?.label}>
              {guests.map((guest) => {
                const state = guestState(guest, now);
                return (
                  <li key={guest.id}>
                    <button
                      type="button"
                      className={styles.row}
                      onClick={() => {
                        setError('');
                        setSheet({ guest });
                      }}
                    >
                      <span className={styles.initials} aria-hidden="true">
                        {initials(guest.name)}
                      </span>
                      <span className={styles.who}>
                        <strong className="ds-person-name">
                          {guest.name}
                          {guest.partySize > 1 && <span className={styles.party}> +{guest.partySize - 1}</span>}
                        </strong>
                        {guest.email && <small className="event-guest-email ds-person-detail" title={guest.email}>{guest.email}</small>}
                      </span>
                      <span className={styles.state} data-tone={state.tone}>
                        {state.text}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {filter !== 'invited' && (previousPages.length > 0 || read.data?.nextCursor) && (
            <div className="event-guest-pagination">
              <Button
                variant="outline"
                size="sm"
                disabled={read.busy || !previousPages.length}
                onClick={() => {
                  setCursor(previousPages.at(-1) ?? '');
                  setPreviousPages((pages) => pages.slice(0, -1));
                }}
              >
                Previous
              </Button>
              <span>Page {previousPages.length + 1}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={read.busy || !read.data?.nextCursor}
                onClick={() => {
                  setPreviousPages((pages) => [...pages, cursor]);
                  setCursor(read.data!.nextCursor!);
                }}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
      {readinessOpen && (
        <EventReadinessDialog
          eventId={campaign.id}
          open={readinessOpen}
          onOpenChange={(open) => {
            if (!open) closePanel(setReadinessOpen);
          }}
          onDetails={onDetails}
          onView={onView}
          onCommunications={() => {
            closePanel(setReadinessOpen);
            window.location.hash = studioNavigationHref('guests.email', { eventId: campaign.id });
          }}
        />
      )}
      <GuestRoutedTools campaign={campaign} panel={routedPanel} recipients={guests} onClose={() => closePanel()} />
      <GuestSheet
        value={sheet?.guest ?? null}
        admitted={!!sheet?.admitted}
        onHold={setHeld}
        scanned={!!sheet?.code}
        code={sheet?.code}
        now={now}
        busy={!!busy}
        archived={!!campaign.archived}
        error={sheet ? error : ''}
        onClose={() => {
          if (!busy) {
            setSheet(null);
            setError('');
          }
        }}
        onCheckIn={(guest, code) => (code ? void admission(guest, code, false) : void checkInParty(guest))}
        onUndo={(guest, code) => {
          if (code) void admission(guest, code, true);
          else if (guest.partySize > 1 || guest.admissions?.length) setPartyUndo(guest);
          else void undoParty(guest);
        }}
        onPromote={(guest) => void promote(guest)}
        onEdit={(guest) => {
          setSheet(null);
          setError('');
          setEditor({ ...guest, checkedIn: !!guest.checkedInAt });
        }}
      />
      <EventConfirmation
        open={!!partyUndo}
        title="Undo entire party?"
        description={`This removes every check-in timestamp for ${partyUndo?.name ?? 'this guest'} and their party.`}
        action="Undo entire party"
        onClose={() => setPartyUndo(null)}
        onConfirm={() => {
          if (partyUndo) void undoParty(partyUndo);
        }}
      />
      <GuestEditor
        key={`guest-${editorSession}-${shownEditor?.id ?? 'closed'}-${shownEditor?.revision ?? 0}`}
        open={!!editor}
        value={shownEditor ?? null}
        draftKey={'event-guest-editor:' + campaign.id + ':' + (shownEditor?.revision ? shownEditor.id : 'new')}
        busy={!!busy}
        error={error}
        onClose={() => setEditor(null)}
        onOrders={() => {
          setEditor(null);
          onView('orders');
        }}
        onAdmission={async (code, undo) => {
          if (!editor?.revision) return;
          const saved = await write<EventGuest>('admission', '/check-in', 'POST', {
            code,
            revision: editor.revision,
            checkIn: !undo,
            undo,
          });
          if (saved) {
            cache.rememberState('event-guest-editor:' + campaign.id + ':' + saved.id, null);
            setEditor((current) => (current?.id === saved.id ? { ...current, ...saved, checkedIn: !!saved.checkedInAt } : current));
          }
        }}
        onSave={async (value) => {
          const saved = await write<EventGuest>('guest', '/guests' + (value.revision ? '/' + value.id : ''), value.revision ? 'PUT' : 'POST', value);
          if (saved) {
            cache.rememberState('event-guest-editor:' + campaign.id + ':' + (value.revision ? value.id : 'new'), null);
            setEditor(null);
            setToast(value.revision ? 'Guest saved.' : 'Guest added.');
          }
        }}
        onDelete={async () => {
          if (!editor?.revision) return;
          if (await write('delete', '/guests/' + editor.id, 'DELETE', { revision: editor.revision })) {
            cache.rememberState('event-guest-editor:' + campaign.id + ':' + editor.id, null);
            setEditor(null);
          }
        }}
      />
      <Dialog
        open={!!imported}
        onOpenChange={(open) => {
          if (!open && !busy) setImported(null);
        }}
      >
        <DialogContent className="event-product-dialog">
          <DialogHeader>
            <DialogTitle>Import guests</DialogTitle>
            <DialogDescription>
              Review {imported?.length ?? 0} guests before importing. Existing guests stay on the list. No messages will be sent.
            </DialogDescription>
          </DialogHeader>
          <div className="event-import-preview">
            {imported?.slice(0, 8).map((guest) => (
              <div key={guest.id}>
                <strong>{guest.name}</strong>
                <small>
                  {guest.email || 'No email'} · {guest.partySize} {guest.partySize === 1 ? 'person' : 'people'} ·{' '}
                  {GUEST_STATUS_LABELS[guest.status]}
                </small>
              </div>
            ))}
            {(imported?.length ?? 0) > 8 && <p>And {imported!.length - 8} more guests.</p>}
          </div>
          {error && (
            <p className="event-product-error" role="alert">
              {error}
            </p>
          )}
          <div className="event-dialog-actions">
            <Button variant="outline" disabled={!!busy} onClick={() => setImported(null)}>
              Cancel
            </Button>
            <Button
              disabled={!!busy}
              onClick={() => {
                if (imported)
                  void write('import', '/guests/import', 'POST', { guests: imported }).then((ok) => {
                    if (ok) {
                      setToast(`${imported.length} guests imported.`);
                      setImported(null);
                    }
                  });
              }}
            >
              {busy ? 'Importing…' : 'Import guests'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DoorProgress({ eventId, checkedIn, going }: { eventId: string; checkedIn: number; going: number }) {
  return (
    <div className={'event-door-progress ' + styles.progress}>
      <p>
        <b>
          <ClimbingCount id={'door:' + eventId} value={checkedIn} phrase={`${checkedIn} of ${going} checked in`} />
        </b>
        <span aria-hidden="true"> of {going} in</span>
      </p>
      <ProgressTrack value={checkedIn} max={going} />
    </div>
  );
}

function answerText(value: SavedAnswer['value']) {
  return Array.isArray(value) ? value.join(', ') : value === true ? 'Agreed' : String(value);
}

function GuestSheet({
  value: liveValue,
  admitted: liveAdmitted,
  onHold,
  scanned: liveScanned,
  code: liveCode,
  now,
  busy,
  archived,
  error: liveError,
  onClose,
  onCheckIn,
  onUndo,
  onPromote,
  onEdit,
}: {
  value: EventGuest | null;
  admitted: boolean;
  onHold: (held: boolean) => void;
  scanned: boolean;
  code?: string;
  now: number;
  busy: boolean;
  archived: boolean;
  error: string;
  onClose: () => void;
  onCheckIn: (guest: EventGuest, code?: string) => void;
  onUndo: (guest: EventGuest, code?: string) => void;
  onPromote: (guest: EventGuest) => void;
  onEdit: (guest: EventGuest) => void;
}) {
  const live = useMemo(
    () => (liveValue ? { value: liveValue, admitted: liveAdmitted, scanned: liveScanned, code: liveCode, error: liveError } : null),
    [liveValue, liveAdmitted, liveScanned, liveCode, liveError],
  );
  const { value = null, admitted = false, scanned = false, code, error = '' } = useHeldValue(live).value ?? {};
  const person = value?.admission;
  const name = person?.name ?? value?.name ?? '';
  const checkedAt = value ? (person ? person.checkedInAt : value.checkedInAt) : null;
  const complete = value ? (person ? !!person.checkedInAt : checkedInPeople(value) >= value.partySize) : false;
  const individual = !person && !!value?.admissions?.length && value.partySize > 1;
  const registered = value
    ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }).format(Date.parse(value.createdAt))
    : '';
  const answers = person?.answers ?? value?.answers ?? [];
  const partyLabel = value && !person && value.partySize > 1 ? `party of ${value.partySize}` : '';
  // Who admitted the guest is known only for the check-in this host just made.
  const host = useReadCache().peek<Profile>('profile')?.firstName?.trim() || 'you';
  const popup = useRef<HTMLDivElement>(null);
  // Admitting swaps the card's content to a taller one. The sheet glides from where its top was
  // instead of jumping: each idle commit records the top, and a commit that moved it plays the
  // difference back as a transform.
  const restingTop = useRef<number | null>(null);
  useLayoutEffect(() => {
    const node = popup.current;
    if (!node || node.getAnimations().length) {
      restingTop.current = null;
      return;
    }
    const top = node.getBoundingClientRect().top;
    const previous = restingTop.current;
    restingTop.current = top;
    const reduced =
      document.documentElement.dataset.reduceMotion === 'true' ||
      matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (previous === null || Math.abs(previous - top) < 1 || reduced) return;
    const duration = parseFloat(getComputedStyle(node).getPropertyValue('--ds-dur-2')) || 200;
    node.animate([{ transform: `translateY(${previous - top}px)` }, { transform: 'none' }], {
      duration,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    });
  });
  return (
    <Dialog
      open={!!liveValue}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        ref={popup}
        initialFocus={popup}
        className={'event-product-dialog event-guest-sheet ' + styles.sheet}
        data-scan={scanned || undefined}
        onFocus={(event) => {
          if (event.target !== popup.current && event.target.matches(':focus-visible')) onHold(true);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) onHold(false);
        }}
      >
        {value && (
          <>
            <span className={styles.sheetInitials} data-admitted={admitted || undefined} aria-hidden="true">
              {admitted ? <SuccessCheck size={64} /> : initials(name)}
            </span>
            <DialogHeader className={styles.sheetHeader}>
              <DialogTitle>{name}</DialogTitle>
              <DialogDescription>
                {[value.ticketName || 'General admission', partyLabel, 'Registered ' + registered].filter(Boolean).join(' · ')}
              </DialogDescription>
            </DialogHeader>
            {answers.length > 0 && (
              <dl className={styles.answers}>
                {answers.map((answer) => (
                  <div key={answer.id}>
                    <dt>{answer.label}</dt>
                    <dd>{answerText(answer.value)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {individual && !admitted && (
              <ul className={styles.admissions} aria-label="Party check-in">
                {value.admissions!.map((admission) => (
                  <li key={admission.id}>
                    <span>{admission.name}</span>
                    <Button
                      variant={admission.checkedInAt ? 'ghost' : 'outline'}
                      size="sm"
                      disabled={busy || archived || value.status !== 'going'}
                      aria-label={(admission.checkedInAt ? 'Undo check in for ' : 'Check in ') + admission.name}
                      onClick={() => (admission.checkedInAt ? onUndo(value, admission.id) : onCheckIn(value, admission.id))}
                    >
                      {admission.checkedInAt ? 'Undo' : 'Check in'}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {complete && checkedAt && (
              <output className={styles.checkedLine} data-admitted={admitted || undefined}>
                {['Checked in', checkedInTime(checkedAt, now), admitted && 'By ' + host].filter(Boolean).join(' · ')}
              </output>
            )}
            {admitted && (
              // Undo takes Check in's place under a still pointer; it shows hover only once the pointer moves.
              <Button
                variant="outline"
                className={styles.undo}
                data-rest=""
                onPointerMove={(event) => delete event.currentTarget.dataset.rest}
                disabled={busy || archived}
                onClick={() => onUndo(value, scanned ? code : undefined)}
              >
                Undo check in
              </Button>
            )}
            {value.status === 'waitlist' && <p className={styles.sheetNote}>On the waitlist</p>}
            {value.status === 'cancelled' && <p className={styles.sheetNote}>Cancelled · no admission</p>}
            {error && (
              <p className="event-product-error" role="alert">
                {error}
              </p>
            )}
            {!admitted && (
              <div className={styles.sheetActions}>
                {value.status === 'going' && !complete && (
                  <Button disabled={busy || archived} onClick={() => onCheckIn(value, scanned ? code : undefined)}>
                    <Check size={16} />
                    {partyLabel ? 'Check in ' + partyLabel : 'Check in'}
                  </Button>
                )}
                {value.status === 'going' && complete && (
                  <Button variant="outline" disabled={busy || archived} onClick={() => onUndo(value, scanned ? code : undefined)}>
                    Undo check in
                  </Button>
                )}
                {value.status === 'waitlist' && (
                  <Button disabled={busy || archived} onClick={() => onPromote(value)}>
                    Promote to going
                  </Button>
                )}
                {!scanned && (
                  <Button variant="outline" disabled={busy} onClick={() => onEdit(value)}>
                    Edit guest
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function GuestRoutedTools({
  campaign,
  panel,
  recipients,
  onClose,
}: {
  campaign: Campaign;
  panel: 'email' | 'readiness' | 'hub' | 'sessions' | null;
  recipients: EventGuest[];
  onClose: () => void;
}) {
  return (
    <>
      {panel === 'email' && !campaign.archived && (
        <EventCommunicationsDialog
          key={campaign.id}
          eventId={campaign.id}
          recipients={recipients}
          open
          onOpenChange={(open) => {
            if (!open) onClose();
          }}
        />
      )}
      <Dialog open={panel === 'hub'} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="event-product-dialog event-guest-tool-dialog">
          <DialogHeader className="sr-only">
            <DialogTitle>Attendee hub</DialogTitle>
            <DialogDescription>Reviewed resources, polls and attendee questions.</DialogDescription>
          </DialogHeader>
          {panel === 'hub' && <EventGuestsHub campaign={campaign} />}
        </DialogContent>
      </Dialog>
      <Dialog open={panel === 'sessions'} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="event-product-dialog event-guest-tool-dialog">
          <DialogHeader className="sr-only">
            <DialogTitle>Sessions & agendas</DialogTitle>
            <DialogDescription>Reviewed sessions and ticket reservations.</DialogDescription>
          </DialogHeader>
          {panel === 'sessions' && <EventGuestsSessions campaign={campaign} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Manage → Attendee hub. */
export function EventGuestsHub({ campaign }: { campaign: Campaign }) {
  return (
    <Suspense fallback={<LoadingIndicator label="Opening attendee hub" />}>
      <EventEngagement key={campaign.id} eventId={campaign.id} archived={!!campaign.archived} />
    </Suspense>
  );
}

/** Manage → Sessions and agenda: the public agenda, then bookable attendee sessions. */
export function EventGuestsSessions({ campaign }: { campaign: Campaign }) {
  const page = useCachedRead<EventRegistration>(
    '/api/events/' + campaign.id + '/registration',
    campaign.revision > 0,
  ).data;
  return (
    <Suspense fallback={<LoadingIndicator label="Opening sessions" />}>
      <EventTicketing
        key={campaign.id + ':' + (page?.revision ?? 0)}
        eventId={campaign.id}
        view="agenda"
        archived={!!campaign.archived}
        published={!!page && page.state !== 'draft'}
        campaign={campaign}
        registration={page ?? undefined}
        slug={page?.slug ?? null}
      />
      <EventSessions key={campaign.id} eventId={campaign.id} archived={!!campaign.archived} />
    </Suspense>
  );
}

/** Manage → Guest emails: the sent history; New email opens the single-guest composer. */
export function EventGuestsEmails({ campaign }: { campaign: Campaign }) {
  const read = useCachedRead<EventGuests>('/api/events/' + campaign.id + '/guests?status=all');
  return <EventEmailHistory eventId={campaign.id} recipients={read.data?.guests ?? []} archived={!!campaign.archived} />;
}

/** Manage → Orders, Tickets, Questions, Event page, Discounts and Reports. */
export function EventGuestsTool({
  campaign,
  view,
  onDetails,
}: {
  campaign: Campaign;
  view: ManageToolView;
  onDetails: () => void;
}) {
  const cache = useReadCache(),
    base = '/api/events/' + campaign.id;
  const registration = useCachedRead<EventRegistration>(base + '/registration', campaign.revision > 0);
  const ticketing = useCachedRead<TicketingRecord>(base + '/ticketing', campaign.revision > 0 && view === 'page');
  const organizer = useCachedRead<OrganizerRecord>('/api/organizers/' + encodeURIComponent(campaign.campaignId ?? ''), view === 'page' && !!campaign.campaignId);
  const [linkEditor, setLinkEditor] = useState(false),
    [pageEditor, setPageEditor] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  const page = registration.data;
  const { load: loadRegistration } = registration;
  const { load: loadTicketing } = ticketing;
  // The page's link and state can change in another tab; returning here rereads them.
  useEffect(() => {
    if (view !== 'page') return;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      void loadRegistration(true);
      void loadTicketing(true);
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [view, loadRegistration, loadTicketing]);
  if (view === 'orders')
    return (
      <Suspense fallback={<LoadingIndicator label="Loading orders" />}>
        <EventOrders eventId={campaign.id} />
      </Suspense>
    );
  const schedule = ticketing.data ? eventSchedule(campaign, ticketing.data.settings) : null;
  const { location: publicLocation, ...publicFacts } = {
    ...eventPageDetails(campaign),
    ...(schedule ? { ...schedule, ...publicEventDate(schedule.startsAt, schedule.timeZone ?? 'UTC') } : {}),
  };
  const publicDetailsChanged =
    !!page?.snapshot &&
    !!ticketing.data &&
    (Object.entries(publicFacts).some(([key, value]) => page.snapshot?.[key as keyof typeof page.snapshot] !== value) ||
      publicLocation?.address !== page.snapshot.location?.address ||
      publicLocation?.lat !== page.snapshot.location?.lat ||
      publicLocation?.lng !== page.snapshot.location?.lng);
  return (
    <>
      {view === 'page' && (
        <>
          <EventReadState
            busy={registration.busy}
            error={registration.error}
            hasData={!!page}
            retry={() => void registration.load(true)}
          />
          {notice && (
            <output className="event-product-notice">
              <Check size={14} />
              {notice}
            </output>
          )}
          {error && (
            <div className="event-product-error" role="alert">
              {error}
            </div>
          )}
          {page && page.state !== 'draft' && publicDetailsChanged && (
            <p className="event-product-notice">
              Your event has changed since this page was published.
            </p>
          )}
        </>
      )}
      <Suspense fallback={<LoadingIndicator label="Loading registration tools" />}>
        <EventTicketing
          key={campaign.id + ':' + (page?.revision ?? 0)}
          eventId={campaign.id}
          view={view}
          archived={!!campaign.archived}
          published={!!page && page.state !== 'draft'}
          campaign={campaign}
          registration={page ?? undefined}
          onDetails={onDetails}
          pageChanged={publicDetailsChanged}
          onPublication={() => {
            setError('');
            setPageEditor(true);
          }}
          slug={page?.slug ?? null}
          linkActions={
            page && page.state !== 'draft' && page.slug && (
              <>
                <LinkField url={location.origin + '/e/' + (page.publicSlug ?? page.slug)} />
                <EventPageQr key={page.publicSlug ?? page.slug} slug={page.publicSlug ?? page.slug} />
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <a
                        className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                        data-slot="button"
                        data-variant="ghost"
                        data-size="icon"
                        href={'/e/' + (page.publicSlug ?? page.slug)}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="View page"
                      />
                    }
                  >
                    <ExternalLink size={18} aria-hidden="true" />
                  </TooltipTrigger>
                  <TooltipContent>View page</TooltipContent>
                </Tooltip>
              </>
            )
          }
          linkRow={
            page?.slug && (
              <ValueRow
                label="Short link"
                value={page.publicSlug && page.publicSlug !== page.slug ? '/e/' + page.publicSlug : 'Add'}
                onPointerEnter={() => void import('./event-link-editor').catch(() => {})}
                onFocus={() => void import('./event-link-editor').catch(() => {})}
                onClick={() => setLinkEditor(true)}
              />
            )
          }
        />
      </Suspense>
      {view === 'page' && page && (
        <div className="studio-value-list v2m-after">
          <ValueRow
            label="Organizer profile"
            value={organizer.data ? (organizer.data.profile.published ? organizer.data.profile.name : 'Not published') : undefined}
            href={studioNavigationHref('organization.public', { organizationId: campaign.campaignId })}
          />
        </div>
      )}
      {linkEditor && page && (
        <Suspense fallback={<LoadingIndicator label="Opening event link" />}>
          <EventLinkEditor
            registration={page}
            onClose={() => setLinkEditor(false)}
            onSaved={(next) => {
              cache.remember(base + '/registration', next);
              void registration.load(false);
              setLinkEditor(false);
              setNotice('Event link updated. Previous links still work.');
            }}
          />
        </Suspense>
      )}
      {page && (
        <RegistrationEditor
          key={pageEditor ? 'page-open' : 'page-closed'}
          campaign={campaign}
          value={page}
          open={pageEditor}
          onClose={() => setPageEditor(false)}
          onDetails={onDetails}
          onSaved={(next) => {
            cache.remember(base + '/registration', next);
            void registration.load(false);
            setPageEditor(false);
            setNotice(
              next.state === 'draft'
                ? 'Event page unpublished.'
                : next.state === 'open'
                  ? 'Your event page is live.'
                  : 'Registration closed. Your guest list is still here.',
            );
          }}
        />
      )}
    </>
  );
}

function GuestEditor({
  open,
  value,
  draftKey,
  busy,
  error,
  onClose,
  onSave,
  onDelete,
  onAdmission,
  onOrders,
}: {
  open: boolean;
  value: GuestDraft | null;
  draftKey: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (value: GuestDraft) => Promise<void>;
  onDelete: () => Promise<void>;
  onAdmission: (code: string, undo: boolean) => Promise<void>;
  onOrders: () => void;
}) {
  const cache = useReadCache();
  const [draft, setDraft] = useState(
    () => cache.peekState<GuestDraft>(draftKey) ?? value,
  );
  const [validation, setValidation] = useState('');
  const [removing, setRemoving] = useState(false);
  const unsaved = JSON.stringify(draft) !== JSON.stringify(value);
  function patch(value: Partial<GuestDraft>) {
    if (!draft) return;
    const next = { ...draft, ...value };
    setDraft(next);
    cache.rememberState(draftKey, next);
  }
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(open) => {
          if (!open && !busy) onClose();
        }}
      >
        <DialogContent className="event-product-dialog">
          <DialogHeader>
            <DialogTitle>
              {value?.revision
                ? 'Guest details'
                : 'Add guest'}
            </DialogTitle>
            <DialogDescription>
              {value?.revision
                ? 'Manage their place and check-in status.'
                : 'This does not send an invitation.'}
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <form
              className="event-product-form"
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = guestInputSchema.safeParse(draft);
                if (!parsed.success) {
                  setValidation('Check the name, email and party size.');
                  return;
                }
                setValidation('');
                void onSave({ ...draft, ...parsed.data });
              }}
            >
              {draft.ticketName && (
                <p className="event-field-hint">Ticket: {draft.ticketName}</p>
              )}
              {!!draft.admissions?.length && (
                <details className="event-guest-answers" open>
                  <summary>
                    Individual check-in · {draft.checkedInCount ?? 0} of{' '}
                    {draft.partySize} checked in
                  </summary>
                  {draft.admissions.map((person) => (
                    <div className="event-admission-row" key={person.id}>
                      <div>
                        <strong>{person.name}</strong>
                        {person.email && <small>{person.email}</small>}
                        {person.answers.map((answer) => (
                          <p key={answer.id}>
                            {answer.label}:{' '}
                            {Array.isArray(answer.value)
                              ? answer.value.join(', ')
                              : answer.value === true
                                ? 'Agreed'
                                : String(answer.value)}
                          </p>
                        ))}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || unsaved || draft.status !== 'going'}
                        onClick={() =>
                          void onAdmission(person.id, !!person.checkedInAt)
                        }
                      >
                        {person.checkedInAt ? 'Undo check-in' : 'Check in'}
                      </Button>
                    </div>
                  ))}
                  {unsaved && (
                    <p className="event-field-hint">
                      Save changes before checking in attendees.
                    </p>
                  )}
                </details>
              )}
              {!!draft.answers?.length && (
                <details className="event-guest-answers">
                  <summary>Registration answers</summary>
                  <dl>
                    {draft.answers.map((answer) => (
                      <div key={answer.id}>
                        <dt>{answer.label}</dt>
                        <dd>
                          {Array.isArray(answer.value)
                            ? answer.value.join(', ')
                            : answer.value === true
                              ? 'Agreed'
                              : String(answer.value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
              {draft.trackingSource && (
                <p className="event-field-hint">
                  Registration source: {draft.trackingSource}
                </p>
              )}
              <Label htmlFor="guest-name">Name</Label>
              <Input
                id="guest-name"
                maxLength={150}
                required
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
                disabled={busy || !!draft.orderId}
              />
              <Label htmlFor="guest-email">Email · optional</Label>
              <Input
                id="guest-email"
                type="email"
                maxLength={254}
                value={draft.email}
                onChange={(e) => patch({ email: e.target.value })}
                disabled={busy || !!draft.orderId}
              />
              <div className="event-form-grid">
                <label htmlFor="guest-party-size">
                  Party size
                  <Input
                    id="guest-party-size"
                    type="number"
                    min={1}
                    max={10}
                    required
                    value={draft.partySize}
                    onChange={(e) =>
                      patch({ partySize: Number(e.target.value) })
                    }
                    disabled={busy || !!draft.orderId}
                  />
                </label>
                <label>
                  Status
                  <select
                    value={draft.status}
                    disabled={busy || !!draft.orderId}
                    onChange={(e) =>
                      patch({
                        status: e.target.value as GuestInput['status'],
                        checkedIn:
                          e.target.value === 'going' ? draft.checkedIn : false,
                      })
                    }
                  >
                    {GUEST_STATUSES.map((s) => (
                      <option value={s} key={s}>
                        {GUEST_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <Label htmlFor="guest-notes">Private notes · optional</Label>
              <Textarea
                id="guest-notes"
                maxLength={1500}
                value={draft.notes}
                onChange={(e) => patch({ notes: e.target.value })}
                disabled={busy}
              />
              {draft.revision && (
                <label className="event-checkbox-label">
                  <input
                    type="checkbox"
                    checked={!!draft.checkedIn}
                    disabled={busy || draft.status !== 'going'}
                    onChange={(e) =>
                      patch({
                        checkedIn: e.target.checked,
                        resetAdmissions: !e.target.checked,
                      })
                    }
                  />
                  {draft.partySize > 1
                    ? `Entire party of ${draft.partySize} checked in`
                    : 'Checked in'}
                </label>
              )}
              {draft.resetAdmissions && (
                <p className="event-field-hint">
                  Saving removes every individual check-in timestamp for this
                  party.
                </p>
              )}
              {(error || validation) && (
                <p className="event-product-error" role="alert">
                  {validation || error}
                </p>
              )}
              <footer>
                {draft.orderId ? (
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={busy || unsaved}
                    onClick={onOrders}
                  >
                    Manage order
                  </Button>
                ) : (
                  draft.revision && (
                    <Button
                      variant="ghost"
                      type="button"
                      className="event-remove-action"
                      disabled={busy}
                      onClick={() => setRemoving(true)}
                    >
                      Remove guest
                    </Button>
                  )
                )}
                <span />
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    cache.rememberState(draftKey, null);
                    onClose();
                  }}
                >
                  Discard draft
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? 'Saving…' : 'Save guest'}
                </Button>
              </footer>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <EventConfirmation
        open={removing}
        title="Remove this guest?"
        description={`Permanently remove ${draft?.name ?? 'this guest'} and their RSVP from this event. Their place will become available.`}
        action="Remove guest"
        onClose={() => setRemoving(false)}
        onConfirm={() => void onDelete()}
      />
    </>
  );
}

