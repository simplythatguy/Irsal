'use client';
import { useEffect, useState } from 'react';
import {
  AtSign,
  CalendarDays,
  CalendarRange,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  Globe,
  Heart,
  Image,
  ListChecks,
  ListOrdered,
  Mail,
  MailPlus,
  MessagesSquare,
  NotebookPen,
  Palette,
  Percent,
  Receipt,
  ScanLine,
  Send,
  SquareKanban,
  Ticket,
  type LucideIcon,
} from 'lucide-react';
import type { EventGuests, EventPlanRecord, EventRegistration } from '@/lib/event-operations';
import type { TicketingRecord } from '@/lib/event-ticketing';
import type { EventDiscountRecord } from '@/lib/event-discounts';
import type { InvitationOverview, MessageOverview } from '@/lib/event-messages';
import type { CommunicationReceipt } from '@/lib/event-communications';
import type { EventReadiness } from '@/lib/event-readiness';
import type { EventSessionsRecord } from '@/lib/event-sessions';
import type { EngagementRecord } from '@/lib/event-engagement';
import { canvasesFor } from '@/lib/canvases';
import { eventIsSettled } from '@/lib/event-workspace';
import { hostStage } from '@/lib/event-page-state';
import { localDay } from '@/lib/moment-label';
import { nextScheduledSend, registrationStall, SEND_NAMES, sendTimeLabel, type AttributedPost, type RegistrationDay } from '@/lib/event-stage';
import { prefillMessage } from '@/lib/event-message-draft';
import { manageGroups, manageLayout, manageLead, manageSavedKey, manageValues, type ManageItem, type ManageSaveFailure } from '@/lib/event-manage-values';
import { ValueList, ValueRow } from '@/components/ui/value-row';
import { SaveNote } from '@/components/ui/save-state';
import { ClimbingCount, DrawnTick, ProgressTrack } from './climbing-count';
import { campaignSchedule, hostFacts } from '@/components/event-page/host-page-model';
import { useCachedRead } from '@/hooks/use-cached-read';
import { useReadCache } from './read-cache';
import { eventClockInstant } from '@/lib/event-dates';
import { StudioBackLink } from './studio-shell';
import type { ManageRow, ManageSlotProps } from './event-slots';

export const MANAGE_ROW_LABELS: Record<ManageRow, string> = {
  details: 'Details',
  branding: 'Branding',
  tickets: 'Tickets',
  questions: 'Questions',
  page: 'Event page',
  discounts: 'Discounts',
  orders: 'Orders',
  emails: 'Guest emails',
  posts: 'Posts',
  'share-accounts': 'Share accounts',
  checklist: 'Checklist',
  'run-of-show': 'Run of show',
  budget: 'Budget',
  notes: 'Notes',
  'check-in': 'Check-in setup',
  sessions: 'Sessions and agenda',
  hub: 'Attendee hub',
  reports: 'Reports',
  series: 'Repeat dates',
};

const ROW_ICONS: Record<string, LucideIcon> = {
  Details: CalendarDays,
  Tickets: Ticket,
  Questions: ListChecks,
  'Event page': Globe,
  Plan: SquareKanban,
  Poster: Image,
  Branding: Palette,
  Posts: Send,
  Invitations: MailPlus,
  'Guest emails': Mail,
  Discounts: Percent,
  'Share accounts': AtSign,
  'Check-in setup': ScanLine,
  'Run of show': ListOrdered,
  'Sessions and agenda': CalendarRange,
  'Attendee hub': MessagesSquare,
  Reports: ChartColumn,
  Orders: Receipt,
  'Thank-you message': Heart,
  Notes: NotebookPen,
};

/** Reads whose saves belong to each row's tool; a save shows "Saved." in its title area. */
const ROW_READS: Partial<Record<ManageRow, readonly string[]>> = {
  tickets: ['/ticketing'],
  questions: ['/ticketing'],
  page: ['/registration', '/ticketing'],
  discounts: ['/discounts'],
  sessions: ['/sessions'],
  hub: ['/engagement'],
};
const SAVED_MS = 2200;

type Deliveries = { deliveries: { status: string }[] };
/** Reports saved before per-post attribution carry no `posts`. */
type Report = { posts?: AttributedPost[]; daily: RegistrationDay[]; sources: { label: string }[]; timeZone?: string };

function ManageTool({ campaign, row, href, tool }: Pick<ManageSlotProps, 'campaign' | 'href' | 'tool'> & { row: ManageRow }) {
  const cache = useReadCache();
  const [saved, setSaved] = useState(0);
  const [failure, setFailure] = useState<ManageSaveFailure | null>(null);
  useEffect(() => {
    const base = '/api/events/' + campaign.id;
    const stops = (ROW_READS[row] ?? []).map((suffix) =>
      cache.observe(base + suffix, (change) => {
        if (change === 'saved') setSaved(Date.now());
      }),
    );
    const savedKey = manageSavedKey(campaign.id);
    stops.push(
      cache.observeState(savedKey, () => {
        const note = cache.peekState(savedKey) as number | ManageSaveFailure | undefined;
        if (typeof note === 'number') {
          setFailure(null);
          setSaved(Date.now());
        } else if (note) setFailure(note);
      }),
    );
    return () => stops.forEach((stop) => stop());
  }, [cache, campaign.id, row]);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(0), SAVED_MS);
    return () => window.clearTimeout(timer);
  }, [saved]);
  const label = MANAGE_ROW_LABELS[row];
  return (
    <section className="event-product event-manage-tool ds-screen" aria-label={label}>
      <StudioBackLink href={href('manage')} label="Manage" />
      <header className="event-product-heading ds-screen-head">
        <h1>{label}</h1>
        <SaveNote
          state={failure ? { kind: 'failed', message: failure.failed } : { kind: saved ? 'saved' : 'idle' }}
          onRetry={failure?.retry}
        />
      </header>
      {tool}
    </section>
  );
}

/**
 * Manage: the event's control room. The current stage's job leads with its progress and every
 * row's live state; other jobs show only rows with something to report; the rest sit in More tools.
 */
export default function EventManage({ campaign, index, row, tool, href, onCopy, onLifecycle }: ManageSlotProps) {
  const cache = useReadCache();
  const [now] = useState(Date.now);
  const saved = campaign.revision > 0;
  const base = '/api/events/' + campaign.id;
  // The list's reads; an open tool reads its own.
  const listing = saved && !(row && tool);
  const registration = useCachedRead<EventRegistration>(base + '/registration', listing);
  const ticketing = useCachedRead<TicketingRecord>(base + '/ticketing', listing);
  const plan = useCachedRead<EventPlanRecord>(base + '/plan', listing);
  const guests = useCachedRead<EventGuests>(base + '/guests', listing);
  const report = useCachedRead<Report>(base + '/reports?scope=event&from=&to=', listing);
  const messages = useCachedRead<MessageOverview>(base + '/messages', listing);
  const emails = useCachedRead<{ items: CommunicationReceipt[] }>(base + '/communications', listing);
  const invitations = useCachedRead<InvitationOverview>(base + '/invitations', listing);
  const discounts = useCachedRead<EventDiscountRecord>(base + '/discounts', listing);
  const readiness = useCachedRead<EventReadiness>(base + '/readiness', listing);
  const sessions = useCachedRead<EventSessionsRecord>(base + '/sessions', listing);
  const hub = useCachedRead<EngagementRecord>(base + '/engagement', listing);
  const posts = useCachedRead<Deliveries>(`/api/publish?design=${campaign.id}&limit=100`, listing);
  if (row && tool) return <ManageTool campaign={campaign} row={row} href={href} tool={tool} />;
  const design = index.designs.find((item) => item.id === campaign.id);
  const settled = design ? eventIsSettled(design, now) : false;
  const schedule = campaignSchedule(campaign.lifecycle);
  const facts = hostFacts({
    schedule,
    settled,
    registration: saved ? registration.data : null,
    checkedIn: guests.data?.summary.checkedIn ?? 0,
    deliveries: posts.data?.deliveries ?? [],
    now,
  });
  const stage = hostStage(facts);
  const organization = index.campaigns.find((group) => group.id === campaign.campaignId);
  const overrides = campaign.organizationOverrides;
  const settings = ticketing.data?.settings;
  const send = nextScheduledSend({ now, messages: messages.data?.items, emails: emails.data?.items });
  const invited = invitations.data?.invited;
  const values = manageValues({
    stage,
    schedule,
    date: campaign.event.date,
    venue: campaign.event.venue || campaign.eventLocation?.address.label || '',
    posters: canvasesFor(campaign).filter((canvas) => canvas.document.layers.length).length,
    organization: organization?.name,
    ownBranding: overrides?.brandKit !== undefined || overrides?.brandBrief !== undefined,
    accountIds: overrides?.connectedAccountIds,
    registration: saved ? registration.data : null,
    ticketing: saved ? settings : null,
    shared: posts.data?.deliveries.filter((delivery) => delivery.status === 'published').length,
    postGuests: report.data?.posts?.reduce((sum, post) => sum + post.going, 0),
    checkedIn: guests.data?.summary.checkedIn,
    orders: guests.data && !guests.data.truncated
      ? new Set(guests.data.guests.flatMap((guest) => (guest.orderId ? [guest.orderId] : []))).size
      : undefined,
    sources: report.data?.sources.length,
    recent: report.data?.daily
      .filter((day) => day.date > localDay(now - 7 * 86_400_000, report.data?.timeZone ?? 'UTC'))
      .reduce((sum, day) => sum + day.registrations, 0),
    invitations: invited && {
      sent: invited.length,
      accepted: invited.filter((person) => person.status === 'accepted').length,
    },
    scheduled: send && SEND_NAMES[send.kind] + ' ' + sendTimeLabel(send.sendAt, now, schedule.timeZone),
    emailsSent: emails.data?.items.filter((item) => item.acceptedAt).length,
    discounts: discounts.data?.settings.offers,
    stalled:
      stage === 'live' &&
      !!report.data &&
      !!registrationStall({ now, startsAt: schedule.startsAt, timeZone: schedule.timeZone, going: facts.going, capacity: facts.capacity, daily: report.data.daily }),
    readiness: readiness.data?.checks,
    sessions: sessions.data
      ? { enabled: !!sessions.data.published?.enabled, count: sessions.data.published?.sessions.length ?? 0 }
      : undefined,
    hub: hub.data ? { enabled: !!hub.data.published?.enabled } : undefined,
    plan: saved ? plan.data?.plan : null,
  });
  const paid = !!settings?.tickets.some((ticket) => ticket.price > 0);
  const title = campaign.event.title.trim() || campaign.name;
  // Thank-you opens Message for those who came; Message still runs its own review.
  const thank = () => {
    if (stage === 'settled' && facts.checkedIn > 0)
      prefillMessage(cache, campaign.id, 'checked_in', `Thank you for coming to ${title}. It was great to see you there.`);
  };
  const start = schedule.startsAt ? eventClockInstant(schedule.startsAt, schedule.timeZone ?? 'UTC') : NaN;
  const counts = { ...facts, eventWeek: stage !== 'settled' && start - now < 7 * 24 * 3_600_000 };
  const lead = manageLead(stage, values, facts);
  const layout = manageLayout(manageGroups({ stage, paid, settled, lead }), values, counts);
  const { headline } = layout.lead;
  const entry = (item: ManageItem, leading = false) => {
    const Icon = ROW_ICONS[item.label] ?? ChevronRight;
    const ready = leading && layout.lead.group.id === 'ready';
    const done = ready && item.state?.done;
    // An undone step in Get ready shows the event page's open ring, the tick's empty place.
    const open = ready && !done && (item.next || item.state?.done === false);
    return (
      <ValueRow
        key={item.label}
        href={href(item.destination!)}
        data-prefetch-href={href(item.destination!)}
        onClick={item.action === 'thank' ? thank : undefined}
        icon={done ? <DrawnTick size={16} label="Done" /> : open ? <span className="manage-ring" /> : <Icon />}
        label={item.label}
        value={item.state?.text}
        tone={item.state?.tone === 'result' ? 'done' : item.state?.tone}
      />
    );
  };
  return (
    <section className="calm-page event-manage ds-screen" aria-labelledby="event-manage-title">
      <StudioBackLink href={href('plan.overview')} label="Event page" />
      <header className="page-heading ds-screen-head">
        <h1 id="event-manage-title">Manage</h1>
      </header>
      <section className="manage-group" data-lead="" aria-labelledby="manage-lead" data-group={layout.lead.group.id}>
        <header className="manage-lead-head">
          <h2 id="manage-lead">{layout.lead.group.title}</h2>
          {headline && (
            <p className="manage-lead-count">
              <ClimbingCount id={`manage:${campaign.id}:${layout.lead.group.id}`} value={headline.value} phrase={headline.phrase} />
              <span aria-hidden="true">{headline.rest}</span>
            </p>
          )}
        </header>
        {headline?.max ? <ProgressTrack className="manage-lead-track" value={headline.value} max={headline.max} /> : null}
        <ValueList className="manage-rows">{layout.lead.items.map((item) => entry(item, true))}</ValueList>
      </section>
      {layout.groups.map(({ id, title, items }) => (
        <section key={id} className="manage-group" aria-labelledby={`manage-${id}`} data-group={id}>
          <h2 id={`manage-${id}`}>{title}</h2>
          <ValueList className="manage-rows">{items.map((item) => entry(item))}</ValueList>
        </section>
      ))}
      {layout.more.length > 0 && (
        <details className="manage-more">
          <summary>
            <span className="ds-count">More tools ({layout.more.length})</span>
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <ValueList className="manage-rows">{layout.more.map((item) => entry(item))}</ValueList>
        </details>
      )}
      <section className="manage-event" aria-label={layout.event.title}>
        <h2>{layout.event.title}</h2>
        <div className="manage-event-actions">
          {layout.event.rows.map((item) =>
            item.destination ? (
              <a key={item.label} href={href(item.destination)} data-prefetch-href={href(item.destination)}>
                {item.label}
              </a>
            ) : (
              <button
                key={item.label}
                type="button"
                data-danger={item.action === 'delete' || undefined}
                onClick={() => (item.action === 'copy' ? onCopy() : onLifecycle(item.action as 'settle' | 'archive' | 'delete'))}
              >
                {item.label}
              </button>
            ),
          )}
        </div>
      </section>
    </section>
  );
}
