'use client';
import { useEffect, useRef, useState } from 'react';
import type { Campaign } from '@/lib/document';
import type {
  EventGuests,
  EventPlanRecord,
  EventRegistration,
  PublicEvent,
} from '@/lib/event-operations';
import type { TicketingRecord } from '@/lib/event-ticketing';
import type { EventDiscountRecord } from '@/lib/event-discounts';
import type { MessageOverview } from '@/lib/event-messages';
import type { CommunicationReceipt } from '@/lib/event-communications';
import {
  eventDateLine,
  hostPageState,
  publicPageState,
  type HostFacts,
  type HostMainButton,
  type HostSecondary,
  type HostStage,
} from '@/lib/event-page-state';
import {
  postAttribution,
  registrationStall,
  stagePanel,
  STAGE_READS,
  type AttributedPost,
  type RegistrationDay,
  type StageDestination,
} from '@/lib/event-stage';
import { prefillMessage } from '@/lib/event-message-draft';
import { detailsPlaceKey } from '@/lib/event-manage-values';
import { ClimbingCount, DrawnTick, ProgressTrack } from '@/components/studio/climbing-count';
import { eventCue } from '@/lib/event-plan-enhancements';
import { eventIsSettled } from '@/lib/event-workspace';
import { publicEventLocation } from '@/lib/event-location';
import { canvasesFor, eventPosterCanvas, eventPosterThumbnail, pendingPosterChoice } from '@/lib/canvases';
import { PosterChoices } from '@/components/studio/poster-choices';
import { posterDrift, posterFacts } from '@/lib/poster-facts';
import { countLabel } from '@/lib/count-label';
import { useCachedRead } from '@/hooks/use-cached-read';
import { useReadCache, useSessionImage, useSessionImageState } from '@/components/studio/read-cache';
import { EventPageTemplate } from './event-page-template';
import { EventMoreMenu, type MoreMenuItem } from './event-more-menu';
import { NextTaskRow } from './next-task-row';
import { StagePanelView } from './stage-panel';
import { campaignSchedule, hostFacts } from './host-page-model';
import { publicMoreItems, publicShareUrl, PublicEventView } from './public-event-view';
import { useEventDateLine } from './use-event-date-line';
import { LoadingIndicator } from '@/components/loading-indicator';
import { ChevronRight, Eye, X } from 'lucide-react';
import { SaveNote, useSaveState } from '@/components/ui/save-state';

/** Places the host page opens. */
export type HostPageDestination =
  | Exclude<StageDestination, 'guests.add'>
  | 'poster'
  | 'invite'
  | 'manage'
  | 'plan'
  | 'guests'
  | 'guests.scan';

export type HostEventPageProps = {
  campaign: Campaign;
  /** Plan may carry the task to open. */
  onNavigate: (destination: HostPageDestination, taskId?: string) => void;
  /** The hash of a destination, so hover and focus prepare its screen and reads. */
  href?: (destination: HostPageDestination) => string;
  /** Each opens its existing native review; none writes on its own. */
  onPublish: () => void;
  onShare: () => void;
  onCheckIn: () => void;
  onRunAgain: () => void;
  onReopen?: () => void;
  onRename: (title: string) => Promise<unknown> | void;
  /** The top bar's View as guest; when given, the shell's route owns the view. */
  guestView?: boolean;
  onGuestView?: (guest: boolean) => void;
  /** The shell's event actions; they join this page's More, the event's one menu. */
  moreItems?: MoreMenuItem[];
  /** Hosted by falls back to the owning organization's name. */
  organization?: string;
  /** Puts a prepared request in the event composer, unsent. */
  onPrepareRequest?: (text: string) => void;
  /** Posters to choose from that have no canvas yet are still being made. */
  posterMaking?: boolean;
  onChoosePoster?: (id: string) => void;
  onOpenPoster?: (id: string) => void;
};

type Deliveries = { deliveries: { status: string }[] };

function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = setInterval(update, 60000);
    window.addEventListener('focus', update);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, []);
  return now;
}

function EditableTitle({
  title,
  disabled,
  onRename,
}: {
  title: string;
  disabled: boolean;
  onRename: (title: string) => Promise<unknown> | void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  if (disabled) return title;
  const value = draft ?? title;
  // The hidden copy sizes the field, so it wraps exactly like the heading text.
  return (
    <span className="ep-title-edit">
      <span aria-hidden="true">{value + '\u200b'}</span>
      <textarea
        aria-label="Event name"
        rows={1}
        spellCheck={false}
        maxLength={200}
        value={value}
        onChange={(event) => setDraft(event.target.value.replace(/\n/g, ''))}
        onFocus={(event) => {
          const field = event.currentTarget;
          requestAnimationFrame(() => {
            if (document.activeElement === field)
              field.setSelectionRange(field.value.length, field.value.length);
          });
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === 'Escape') {
            event.stopPropagation();
            cancelled.current = true;
            event.currentTarget.blur();
          }
        }}
        onBlur={() => {
          const next = value.replace(/\s+/g, ' ').trim();
          if (!cancelled.current && next && next !== title) void onRename(next);
          cancelled.current = false;
          setDraft(null);
        }}
      />
    </span>
  );
}

/**
 * The reviewed public page as an unregistered guest sees it. Its buttons open the
 * real public page instead of registering, so the preview never writes.
 */
function GuestView({
  registration,
  error,
  now,
  onPublish,
}: {
  /** Undefined while the page record loads; null for an unsaved event. */
  registration: EventRegistration | null | undefined;
  error: string;
  now: number;
  /** Offered when nothing is published, so the empty preview leads to its one action. */
  onPublish?: () => void;
}) {
  const published = !!registration && registration.state !== 'draft';
  const slug = registration?.publicSlug ?? registration?.slug ?? '';
  const read = useCachedRead<PublicEvent>(
    '/api/events/public/' + encodeURIComponent(slug),
    published && !!slug,
  );
  const [notice, setNotice] = useState('');
  const dateLine = useEventDateLine(read.data ?? null);
  if (registration === undefined)
    return error ? (
      <p className="ep-preview-empty">{error}</p>
    ) : (
      <LoadingIndicator label="Opening guest view" page />
    );
  if (!published || !slug)
    return (
      <div className="ep-preview-empty">
        <p>Nothing is published yet.</p>
        {onPublish && (
          <button type="button" className="ep-primary" onClick={onPublish}>
            Publish
          </button>
        )}
      </div>
    );
  const event = read.data;
  if (!event)
    return read.error ? (
      <p className="ep-preview-empty">{read.error}</p>
    ) : (
      <LoadingIndicator label="Opening guest view" page />
    );
  const state = publicPageState(event, now, {
    registration: 'none',
    checkedIn: false,
    invitation: null,
  });
  const openPublic = () => window.open('/e/' + slug, '_blank', 'noopener');
  return (
    <PublicEventView
      slug={slug}
      event={event}
      dateLine={dateLine}
      status={state.status}
      actions={
        <>
          {state.main && (
            <button type="button" className="ep-primary" onClick={openPublic}>
              {state.main.label}
            </button>
          )}
          <EventMoreMenu
            items={publicMoreItems(event, {
              onShareLink: () =>
                void navigator.clipboard
                  .writeText(publicShareUrl(event))
                  .then(() => setNotice('Link copied.'))
                  .catch(() => undefined),
              onFindTicket: openPublic,
            })}
          />
        </>
      }
      afterActions={notice && <output className="public-event-notice">{notice}</output>}
    />
  );
}

/** Reports saved before per-post attribution carry no `posts`. */
type Report = { posts?: AttributedPost[]; daily: RegistrationDay[] };

/**
 * Counts as large tabular numerals over a thin track. Live: going, spots left and posts
 * live. Event day: check-ins. Settled: the recap.
 */
function HostStats({
  eventId,
  stage,
  facts,
  firstGuest,
  attribution,
  onAttribution,
}: {
  eventId: string;
  stage: HostStage;
  facts: HostFacts;
  firstGuest: boolean;
  /** Posts whose tracked links brought guests, from the event's report; it opens Manage → Posts. */
  attribution?: { label: string; going: number } | null;
  onAttribution?: () => void;
}) {
  if (stage === 'event_day' && facts.going === 0) return <EventStatusText text="Today" />;
  if (stage === 'event_day') {
    const everyone = facts.checkedIn >= facts.going;
    return (
      <div className="ep-stats">
        <p className="ep-stat-row">
          <span className="ep-stat">
            <ClimbingCount id={'in:' + eventId} value={facts.checkedIn} phrase={`${facts.checkedIn} of ${facts.going} checked in`} className="ep-stat-number" />
            <span aria-hidden="true">of {facts.going} in</span>
          </span>
          {everyone && (
            <span className="ep-moment">
              <DrawnTick size={16} draw />
              Everyone’s in.
            </span>
          )}
        </p>
        <ProgressTrack value={facts.checkedIn} max={facts.going} />
      </div>
    );
  }
  if (stage === 'settled') {
    if (facts.going === 0 || facts.checkedIn === 0)
      return <EventStatusText text={facts.going > 0 ? `Ended · ${facts.going} going` : 'Ended'} />;
    return (
      <div className="ep-stats ep-recap">
        <p className="ep-recap-count">
          <ClimbingCount id={'came:' + eventId} value={facts.checkedIn} phrase={`${facts.checkedIn} came, of ${facts.going} going`} className="ep-recap-number" />
          <span className="ep-recap-word" aria-hidden="true">came.</span>
        </p>
        <p className="ep-recap-line ds-num">
          of {facts.going} going · {Math.round((facts.checkedIn / facts.going) * 100)}%
        </p>
      </div>
    );
  }
  const left = facts.capacity === null ? null : Math.max(0, facts.capacity - facts.going);
  const items = [
    facts.going > 0 && { id: 'going', value: facts.going, label: 'going' },
    left !== null && { id: 'left', value: left, label: left === 1 ? 'spot left' : 'spots left' },
    facts.postsLive > 0 && {
      id: 'posts',
      value: facts.postsLive,
      label: facts.postsLive === 1 ? 'post live' : 'posts live',
    },
  ].filter((item) => !!item);
  if (!items.length) return <EventStatusText text="Live" tone="confirmed" />;
  const phrase = items.map((item) => `${item.value} ${item.label}`).join(' · ');
  return (
    <div className="ep-stats">
      <p className="ep-stat-row">
        {items.map((item, index) => (
          <span key={item.id} className="ep-stat" aria-hidden={index > 0 || undefined}>
            <ClimbingCount
              id={item.id + ':' + eventId}
              value={item.value}
              phrase={index === 0 ? phrase : undefined}
              className="ep-stat-number"
            />
            <span aria-hidden="true">{item.label}</span>
          </span>
        ))}
      </p>
      {facts.capacity !== null && facts.capacity > 0 && <ProgressTrack value={facts.going} max={facts.capacity} />}
      {attribution && !firstGuest && (
        <button type="button" className="ep-attribution" onClick={onAttribution}>
          <span>
            {attribution.label} <strong className="ds-num">{countLabel(attribution.going, 'guest')}</strong>
          </span>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      )}
      {firstGuest && (
        <p className="ep-moment">
          <DrawnTick size={16} draw />
          First guest is in.
        </p>
      )}
    </div>
  );
}

function EventStatusText({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'confirmed' }) {
  return (
    <output className="ep-status" data-tone={tone}>
      {tone === 'confirmed' && <span className="ep-live-dot" aria-hidden="true" />}
      {text}
    </output>
  );
}

export function HostEventPage({
  campaign,
  onNavigate,
  href,
  onPublish,
  onShare,
  onCheckIn,
  onRunAgain,
  onReopen,
  onRename,
  guestView,
  onGuestView,
  moreItems = [],
  organization,
  onPrepareRequest,
  posterMaking = false,
  onChoosePoster,
  onOpenPoster,
}: HostEventPageProps) {
  const cache = useReadCache();
  const now = useMinuteClock();
  const titleSave = useSaveState();
  const [localView, setLocalView] = useState<'host' | 'guest'>('host');
  const view = guestView === undefined ? localView : guestView ? 'guest' : 'host';
  const setView = (next: 'host' | 'guest') =>
    onGuestView ? onGuestView(next === 'guest') : setLocalView(next);
  const root = useRef<HTMLDivElement>(null);
  const saved = campaign.revision > 0;
  const base = '/api/events/' + campaign.id;
  const registrationRead = useCachedRead<EventRegistration>(base + '/registration', saved);
  const guestsRead = useCachedRead<EventGuests>(base + '/guests', saved);
  const planRead = useCachedRead<EventPlanRecord>(base + '/plan', saved);
  const postsRead = useCachedRead<Deliveries>(
    `/api/publish?design=${campaign.id}&limit=100`,
    saved,
  );
  // A new poster replaces the shown one only once its image has loaded, so the frame never empties.
  const posterSource = eventPosterThumbnail(campaign) ?? undefined;
  const nextPoster = useSessionImageState(posterSource);
  const [shownPosterSource, setShownPosterSource] = useState(posterSource);
  const shownPoster = useSessionImage(shownPosterSource);
  if (posterSource !== shownPosterSource && (!posterSource || nextPoster.status === 'ready' || nextPoster.status === 'error'))
    setShownPosterSource(posterSource);
  const poster = posterSource === shownPosterSource ? nextPoster.url : shownPoster;

  const registration = saved ? registrationRead.data : null;
  const schedule = campaignSchedule(campaign.lifecycle);
  const posterCanvas = eventPosterCanvas(campaign);
  // Asked-for options stand side by side in the poster's place until one is chosen.
  const choice = pendingPosterChoice(campaign);
  const posterChoices =
    choice && onChoosePoster && choice.candidates.some((candidate) => candidate.canvas || posterMaking) ? (
      <PosterChoices candidates={choice.candidates} making={posterMaking} framed name={campaign.name} onChoose={onChoosePoster} onOpen={onOpenPoster} />
    ) : undefined;
  const facts = hostFacts({
    schedule,
    settled: eventIsSettled(campaign, now),
    registration,
    checkedIn: guestsRead.data?.summary.checkedIn ?? 0,
    deliveries: postsRead.data?.deliveries ?? [],
    now,
  });
  const state = hostPageState(facts);
  const needs = new Set(saved ? STAGE_READS[state.stage] : []);
  const ticketingRead = useCachedRead<TicketingRecord>(base + '/ticketing', needs.has('ticketing'));
  const reportRead = useCachedRead<Report>(base + '/reports?scope=event&from=&to=', needs.has('report'));
  const messagesRead = useCachedRead<MessageOverview>(base + '/messages', needs.has('messages'));
  const emailsRead = useCachedRead<{ items: CommunicationReceipt[] }>(base + '/communications', needs.has('emails'));
  const paid = !!ticketingRead.data?.settings.tickets.some((ticket) => ticket.price > 0);
  // Offers matter only to a paid event whose registrations have stalled.
  const stalled =
    state.stage === 'live' &&
    paid &&
    !!reportRead.data &&
    !!registrationStall({
      now,
      startsAt: schedule.startsAt,
      timeZone: schedule.timeZone,
      going: facts.going,
      capacity: facts.capacity,
      daily: reportRead.data.daily,
    });
  const discountsRead = useCachedRead<EventDiscountRecord>(base + '/discounts', stalled);
  // The first guest is a once-per-event moment, shown only when this tab saw zero first.
  const seenKey = 'event-going-seen:' + campaign.id;
  const [seenGoing, setSeenGoing] = useState(() => cache.peekState<number>(seenKey));
  const [firstGuest, setFirstGuest] = useState(false);
  if (state.stage === 'live' && registration && seenGoing !== facts.going) {
    setSeenGoing(facts.going);
    setFirstGuest(seenGoing === 0 && facts.going > 0);
  }
  useEffect(() => {
    if (seenGoing !== undefined) cache.rememberState(seenKey, seenGoing);
  }, [cache, seenKey, seenGoing]);
  useEffect(() => {
    if (!firstGuest) return;
    const timer = setTimeout(() => setFirstGuest(false), 2200);
    return () => clearTimeout(timer);
  }, [firstGuest]);
  const stageKnown = !saved || !!registration || state.stage === 'settled';
  const needsCheckIns =
    state.stage === 'event_day' || (state.stage === 'settled' && !!registration?.registered);
  const countsKnown = !needsCheckIns || !!guestsRead.data;
  const unavailable =
    (!stageKnown && !!registrationRead.error) || (!countsKnown && !!guestsRead.error);
  const status = unavailable
    ? { text: 'Couldn’t load the latest counts.', tone: 'action' as const }
    : stageKnown && countsKnown
      ? state.status
      : { text: '', tone: 'neutral' as const };

  if (view === 'guest')
    return (
      <div className="ep-host-page ep-scope" data-guest="" ref={root}>
        <GuestView registration={registration} error={registrationRead.error} now={now} onPublish={onPublish} />
        <div className="ep-guest-dock">
          <p className="ep-guest-cue">
            <button type="button" className="ep-icon" aria-label="Exit guest view" title="Exit guest view" onClick={() => setView('host')}>
              <X size={16} aria-hidden="true" />
            </button>
            <Eye size={16} aria-hidden="true" />
            <span>Guest view</span>
          </p>
        </div>
      </div>
    );

  const event = campaign.event;
  const title = event.title.trim() || campaign.name;
  const point = publicEventLocation(campaign.eventLocation, event.venue);
  const run: Record<HostMainButton['kind'], () => void> = {
    publish: onPublish,
    share: onShare,
    check_in: onCheckIn,
    run_again: onRunAgain,
  };
  const beside: Record<HostSecondary['kind'], () => void> = {
    invite: () => onNavigate('invite'),
    message: () => onNavigate('message'),
    // Message opens prefilled for those who came; it still runs its own review.
    thank: () => {
      prefillMessage(cache, campaign.id, 'checked_in', `Thank you for coming to ${title}. It was great to see you there.`);
      onNavigate('message');
    },
  };
  const besideHref = (kind: HostSecondary['kind']) => href?.(kind === 'invite' ? 'invite' : 'message');
  const shown = new Set(state.secondary.map((action) => action.kind));
  const more: MoreMenuItem[] = [
    ...(state.main.kind !== 'share' ? [{ label: 'Share', onSelect: onShare }] : []),
    ...(shown.has('invite') ? [] : [{ label: 'Invite', onSelect: beside.invite }]),
    ...(shown.has('message') ? [] : [{ label: 'Message', onSelect: beside.message }]),
    { label: 'Poster', onSelect: () => onNavigate('poster') },
    { label: 'View as guest', onSelect: () => setView('guest') },
    ...(state.stage === 'settled' && onReopen ? [{ label: 'Reopen', onSelect: onReopen }] : []),
    ...moreItems,
  ];

  const plan = planRead.data;
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: campaign.lifecycle?.timeZone,
  }).format(now);
  const task = plan?.plan.tasks.length ? (
    <NextTaskRow
      eventId={campaign.id}
      record={plan}
      today={today}
      disabled={!!campaign.archived}
      onOpen={(taskId) => onNavigate('plan', taskId)}
      onReload={() => void planRead.load(true)}
    />
  ) : null;
  const cue = plan
    ? eventCue(plan.plan.agenda, cache.peekState<string>('event-live-cue:' + campaign.id) ?? null)
    : null;
  const drift = posterDrift(posterFacts(posterCanvas, canvasesFor(campaign)), schedule, event.venue, now);
  const panel = stagePanel({
    stage: state.stage,
    now,
    schedule,
    facts,
    venue: event.venue.trim(),
    pinned: !!point,
    slug: registration?.publicSlug ?? registration?.slug ?? null,
    host: typeof window === 'undefined' ? '' : window.location.host,
    ticketing: ticketingRead.data?.settings,
    report: reportRead.data ? { daily: reportRead.data.daily, posts: reportRead.data.posts ?? [] } : undefined,
    discounts: discountsRead.data?.settings.offers,
    messages: messagesRead.data?.items,
    emails: emailsRead.data?.items,
    agenda: cue ? { items: plan!.plan.agenda, current: cue.current, next: cue.next } : undefined,
    hasTasks: !!task,
    reflection: plan?.plan.reflection,
    poster: drift,
  });
  // Every place action opens Details straight into its place sheet, with search focused.
  const openPlace = () => {
    cache.rememberState(detailsPlaceKey(campaign.id), true);
    onNavigate('details');
  };
  const openStage = (to: StageDestination) => {
    if (to === 'details') return openPlace();
    // Update opens Poster with the edit written out in the composer; nothing is sent until the host sends it.
    if (to === 'poster' && drift) onPrepareRequest?.(drift.request);
    if (to !== 'guests.add') return onNavigate(to);
    // Guests opens its add-guest editor once on arrival; nothing is saved until the host saves.
    cache.rememberState('event-guests-add:' + campaign.id, true);
    onNavigate('guests');
  };
  return (
    <div className="ep-host-page ep-scope" data-stage={state.stage} ref={root}>
      <EventPageTemplate
        poster={poster ? { src: poster, alt: title + ' poster' } : null}
        posterChoices={posterChoices}
        onPoster={() => onNavigate('poster')}
        title={
          <EditableTitle
            title={title}
            disabled={!!campaign.archived}
            onRename={(next) => void titleSave.run(async () => await onRename(next))}
          />
        }
        titleNote={<SaveNote state={titleSave.state} onRetry={titleSave.retry} />}
        dateLine={eventDateLine(
          schedule,
          { date: event.date, time: event.time },
          { wording: false, zone: 'auto' },
        )}
        placeLine={event.venue.trim()}
        status={status}
        stats={
          !unavailable && stageKnown && countsKnown && state.stage !== 'draft' ? (
            <HostStats
              eventId={campaign.id}
              stage={state.stage}
              facts={facts}
              firstGuest={firstGuest}
              attribution={state.stage === 'live' ? postAttribution(reportRead.data?.posts) : null}
              onAttribution={() => onNavigate('posts')}
            />
          ) : undefined
        }
        actions={
          <>
            {unavailable ? (
              <button
                type="button"
                className="ep-outline"
                onClick={() => {
                  void registrationRead.load(true);
                  void guestsRead.load(true);
                }}
              >
                Retry
              </button>
            ) : (
              stageKnown && (
                <button type="button" className="ep-primary" onClick={run[state.main.kind]}>
                  {state.main.label}
                </button>
              )
            )}
            {state.secondary.map(({ kind, label }) => (
              <button
                key={kind}
                type="button"
                className="ep-outline ep-host-secondary"
                data-prefetch-href={besideHref(kind)}
                onClick={beside[kind]}
              >
                {label}
              </button>
            ))}
            <EventMoreMenu items={more} />
          </>
        }
        quietActions={
          state.secondary.length
            ? state.secondary.map(({ kind, label }) => (
                <button key={kind} type="button" className="ep-outline" data-prefetch-href={besideHref(kind)} onClick={beside[kind]}>
                  {label}
                </button>
              ))
            : undefined
        }
        nextStep={
          stageKnown && !unavailable ? (
            <StagePanelView
              panel={panel}
              task={task}
              onOpen={openStage}
              href={(to) => href?.(to === 'guests.add' ? 'guests' : to)}
              onManage={() => onNavigate('manage')}
              manageHref={href?.('manage')}
            />
          ) : undefined
        }
        about={event.description.trim()}
        location={
          event.venue.trim()
            ? {
                venue: event.venue.trim(),
                ...(point
                  ? { address: point.address, point: { lat: point.lat, lng: point.lng } }
                  : {}),
              }
            : null
        }
        hostedBy={
          event.organizer.trim() || organization
            ? { name: event.organizer.trim() || organization! }
            : null
        }
        // The draft's stage row owns Add spot; after the event nobody needs directions.
        onAddSpot={
          campaign.archived || state.stage === 'draft' || state.stage === 'settled'
            ? undefined
            : openPlace
        }
        composerSpace
      />
    </div>
  );
}

/** Destinations the host page opens; each is a member of `StudioNavigationDestination`. */
type HostDestination =
  | 'canvas'
  | 'share'
  | 'invite'
  | 'message'
  | 'manage'
  | 'plan.checklist'
  | 'plan.run-of-show'
  | 'plan.notes'
  | 'guests.list'
  | 'guests.check-in'
  | 'guests.tickets'
  | 'guests.form.questions'
  | 'guests.form.page'
  | 'guests.email'
  | 'guests.reports'
  | 'monitoring.posts'
  | 'manage.discounts'
  | 'event.details';

/**
 * Structurally `EventPageSlotProps` from `components/studio/event-slots.ts`, plus the optional
 * `onPublish` and `onReopen` callbacks the integrator adds to that type. Without them the page
 * hides Reopen and Publish opens Share.
 */
export type HostEventPageSlotProps = {
  campaign: Campaign;
  route: unknown;
  index: { campaigns: { id: string; name: string }[] };
  href: (destination: HostDestination) => string;
  onOpen: (destination: HostDestination) => void;
  onRename: (name: string) => Promise<unknown> | void;
  onCopy: () => void;
  onPublish?: () => void;
  onReopen?: () => void;
  guestView?: boolean;
  onGuestView?: (guest: boolean) => void;
  moreItems?: MoreMenuItem[];
  onPrepareRequest?: (text: string) => void;
  posterMaking?: boolean;
  onChoosePoster?: (id: string) => void;
  onOpenPoster?: (id: string) => void;
};

const NAVIGATION: Record<HostPageDestination, HostDestination> = {
  poster: 'canvas',
  share: 'share',
  invite: 'invite',
  message: 'message',
  manage: 'manage',
  plan: 'plan.checklist',
  'plan.run_of_show': 'plan.run-of-show',
  'plan.notes': 'plan.notes',
  guests: 'guests.list',
  'guests.scan': 'guests.check-in',
  details: 'event.details',
  tickets: 'guests.tickets',
  questions: 'guests.form.questions',
  page: 'guests.form.page',
  emails: 'guests.email',
  reports: 'guests.reports',
  posts: 'monitoring.posts',
  discounts: 'manage.discounts',
};

export default function HostEventPageSlot({
  campaign,
  index,
  href,
  onOpen,
  onRename,
  onCopy,
  onPublish,
  onReopen,
  guestView,
  onGuestView,
  moreItems,
  onPrepareRequest,
  posterMaking,
  onChoosePoster,
  onOpenPoster,
}: HostEventPageSlotProps) {
  return (
    <HostEventPage
      campaign={campaign}
      onNavigate={(destination) => onOpen(NAVIGATION[destination])}
      href={(destination) => href(NAVIGATION[destination])}
      onPublish={() => (onPublish ? onPublish() : onOpen('share'))}
      onShare={() => onOpen('share')}
      onCheckIn={() => onOpen('guests.check-in')}
      onRunAgain={() => onCopy()}
      onReopen={onReopen && (() => onReopen())}
      onRename={onRename}
      guestView={guestView}
      onGuestView={onGuestView}
      moreItems={moreItems}
      organization={index.campaigns.find((group) => group.id === campaign.campaignId)?.name}
      onPrepareRequest={onPrepareRequest}
      posterMaking={posterMaking}
      onChoosePoster={onChoosePoster}
      onOpenPoster={onOpenPoster}
    />
  );
}
