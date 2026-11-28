'use client';
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  ChevronRight,
  Copy,
  Download,
  RefreshCw,
  Plus,
  QrCode,
  Ticket,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '@/lib/client';
import type { Campaign } from '@/lib/document';
import type { EventRegistration } from '@/lib/event-operations';
import { eventLocationUrl, publicEventLocation } from '@/lib/event-location';
import {
  eventSchedule,
  registrationCutoff,
  scheduleTime,
} from '@/lib/event-schedule';
import { eventDateLine } from '@/lib/event-page-state';
import { formatEventDate, formatLocalDate, localDay, momentLabel, viewerZone, zoneSuffix } from '@/lib/moment-label';
import { eventClockInstant } from '@/lib/event-dates';
import { ValueList, ValueRow } from '@/components/ui/value-row';
import { SaveButton } from '@/components/ui/save-state';
import { ValueChoice } from './choice-select';
import { ValueDisclosure } from './value-disclosure';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

import styles from './organizer-tools.module.css';
import { eventTabKeyDown } from '@/lib/event-tabs';
import { openStudioView, useStudioLocation } from '@/hooks/use-studio-location';
import { studioReportSectionSchema } from '@/lib/studio-navigation';
import {
  DEFAULT_FINANCE_FILTERS,
  type FinanceFilters,
} from '@/lib/event-finance';
import { EVENT_CATEGORIES } from '@/lib/event-discovery';
import {
  currencyScale,
  formatMoney,
  parseMoney,
  REFUND_POLICIES,
  TICKET_CURRENCIES,
  type TicketCurrency,
} from '@/lib/event-money';
import { useCachedRead } from '@/hooks/use-cached-read';
import { postLinkLabel } from '@/lib/social-post-links';
import {
  csvCell,
  GUEST_STATUS_LABELS,
  type EventGuest,
} from '@/lib/event-operations';
import {
  ticketingSettingsSchema,
  publicTicketingSettingsSchema,
  ticketTypeSchema,
  type TicketingRecord,
  type TicketingSettings,
  type TicketType,
  type RegistrationQuestion,
} from '@/lib/event-ticketing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { LoadingIndicator } from '@/components/loading-indicator';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useReadCache } from './read-cache';
import { ClimbingCount, ProgressTrack } from './climbing-count';
import { EventConfirmation } from './event-confirmation';
import { EventDiscounts } from './event-discounts';
import {
  EventEmpty,
  EventReadState,
  EventSection,
  downloadEventFile,
} from './event-product-ui';

type View = 'tickets' | 'questions' | 'page' | 'agenda' | 'discounts' | 'check-in' | 'reports';
import { loadEventFinance } from './screen-modules';
import { DateField } from './date-field';
const EventFinance = loadEventFinance.Screen;
const RegistrationFormCopy = lazy(() =>
  import('./registration-form-copy').then((m) => ({
    default: m.RegistrationFormCopy,
  })),
);
const TicketScanner = lazy(() =>
  import('./ticket-scanner').then((module) => ({
    default: module.TicketScanner,
  })),
);
const localTime = (value: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
const onlineHost = (value: string) => {
  try {
    return new URL(value.trim()).host || value.trim();
  } catch {
    return value.trim();
  }
};
const isoTime = (value: string) =>
  value && Number.isFinite(new Date(value).getTime())
    ? new Date(value).toISOString()
    : null;
function TimeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const id = useId();
  return (
    <label htmlFor={id}>
      {label}
      <DateField
        mode="datetime"
        label={label}
        optional
        id={id}
        value={localTime(value)}
        onValueChange={(value) => onChange(isoTime(value))}
      />
    </label>
  );
}
function Toggle({
  children,
  checked,
  onChange,
}: {
  children: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="event-checkbox-label">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {children}
    </label>
  );
}
export function EventTicketing({
  eventId,
  view,
  archived,
  published,
  slug,
  campaign,
  registration,
  onDetails,
  onPublication,
  linkActions,
  linkRow,
  pageChanged = false,
}: {
  eventId: string;
  view: View;
  /** The private event differs from the published snapshot, so the page review has something to publish. */
  pageChanged?: boolean;
  /** Copy link, Edit link and refresh, shown with the publication state. */
  linkActions?: React.ReactNode;
  /** The page's own link as the first row of its settings, opening the link editor. */
  linkRow?: React.ReactNode;
  campaign?: Campaign;
  registration?: EventRegistration;
  onDetails?: () => void;
  onPublication?: () => void;
  archived: boolean;
  published: boolean;
  slug: string | null;
}) {
  const url = '/api/events/' + eventId + '/ticketing',
    cache = useReadCache();
  const draftKey = 'event-ticketing-draft:' + eventId,
    operationKey = 'event-ticketing-operation:' + eventId;
  const read = useCachedRead<TicketingRecord>(url);
  const [draft, setDraft] = useState<TicketingRecord | null>(
      () => cache.peekState<TicketingRecord>(draftKey) ?? null,
    ),
    [saved, setSaved] = useState<TicketingRecord | null>(read.data);
  const [operation, setOperation] = useState<{
    promise: Promise<TicketingRecord>;
  } | null>(() => cache.peekState(operationKey) ?? null);
  if (read.data && !draft) {
    setDraft(structuredClone(read.data));
    setSaved(read.data);
  }
  if (read.data && !saved) setSaved(read.data);
  const [ticket, setTicket] = useState<TicketType | null>(null),
    [question, setQuestion] = useState<RegistrationQuestion | null>(null),
    [copyForm, setCopyForm] = useState(false);
  const routeSection = useStudioLocation().params.get('section');
  const registrationReady = view === 'tickets' && !!draft;
  useEffect(() => {
    if (registrationReady && routeSection === 'registration')
      document.getElementById('registration')?.scrollIntoView({ block: 'start' });
  }, [registrationReady, routeSection]);
  const busy = !!operation;
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [review, setReview] = useState<TicketingRecord | null>(null);
  const [remove, setRemove] = useState<{
    label: string;
    action: () => void;
  } | null>(null);
  useEffect(() => {
    if (!operation) return;
    let active = true;
    void operation.promise
      .then((result) => {
        if (active) {
          setDraft(result);
          setSaved(result);
          setNotice('Registration settings saved.');
        }
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message);
      })
      .finally(() => {
        if (active) setOperation(null);
      });
    return () => {
      active = false;
    };
  }, [operation]);
  const dirty =
    !!draft &&
    JSON.stringify(draft.settings) !== JSON.stringify(saved?.settings);
  if (read.data && saved && read.data.revision > saved.revision && !busy) {
    setSaved(read.data);
    if (!dirty) setDraft(structuredClone(read.data));
  }
  function change(patch: Partial<TicketingSettings>) {
    if (!draft || busy || archived || cache.peekState(operationKey)) return;
    const next = { ...draft, settings: { ...draft.settings, ...patch } };
    setDraft(next);
    cache.rememberState(draftKey, next);
    setNotice('');
  }
  async function save(value: TicketingRecord) {
    if (busy || archived || cache.peekState(operationKey)) return;
    setDraft(value);
    cache.rememberState(draftKey, value);
    setError('');
    const next = {
      promise: Promise.resolve()
        .then(() =>
          api<TicketingRecord>(url, {
            method: 'PUT',
            body: JSON.stringify({
              revision: value.revision,
              settings: value.settings,
            }),
          }),
        )
        .then((result) => {
          if (cache.peekState(operationKey) !== next) return result;
          cache.remember(url, result);
          cache.invalidate('/api/events/' + eventId + '/registration');
          if (cache.peekState(draftKey) === value)
            cache.rememberState(draftKey, null);
          return result;
        })
        .finally(() => {
          if (cache.peekState(operationKey) === next)
            cache.rememberState(operationKey, null);
        }),
    };
    cache.rememberState(operationKey, next);
    setOperation(next);
    await next.promise.catch(() => {});
  }
  function prepare() {
    if (!draft) return;
    const parsed = ticketingSettingsSchema.safeParse(draft.settings);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    const schedule = eventSchedule(campaign ?? {}, parsed.data);
    const publicSettings = publicTicketingSettingsSchema.safeParse({
      ...parsed.data,
      ...(!published && campaign
        ? { ...schedule, timeZone: schedule.timeZone ?? parsed.data.timeZone }
        : {}),
    });
    if (!publicSettings.success) {
      setError(publicSettings.error.issues[0].message);
      return;
    }
    const exact = { ...draft, settings: parsed.data };
    if (published || exact.settings.listing === 'public')
      setReview(structuredClone(exact));
    else void save(exact);
  }
  if (view === 'check-in')
    return <TicketCheckIn eventId={eventId} archived={archived} />;
  if (view === 'reports') return <EventReports eventId={eventId} slug={slug} />;
  if (view === 'discounts') return <EventDiscounts eventId={eventId} readOnly={archived} />;
  const settings = draft?.settings;
  const pagePublication = view === 'page' && !!onPublication;
  const saveState = [dirty && 'Unsaved changes', archived && 'Archived event']
    .filter(Boolean)
    .join(' · ');
  const saveActions = settings && (
    <div className="event-inline-actions">
      {dirty && (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() =>
            setRemove({
              label: 'Discard unsaved registration changes?',
              action: () => {
                setDraft(saved && structuredClone(saved));
                cache.rememberState(draftKey, null);
                setError('');
              },
            })
          }
        >
          Discard
        </Button>
      )}
      {pagePublication && !dirty ? (
        // Like every save, quiet until guests would see something new. The status line opens the
        // same review, where the page can be closed or unpublished.
        <SaveButton
          dirty={registration?.state === 'draft' || pageChanged}
          pending={busy}
          disabled={archived || !registration}
          onClick={onPublication}
        >
          {registration?.state === 'draft' ? 'Review and publish' : 'Review changes'}
        </SaveButton>
      ) : (
        <SaveButton dirty={dirty} pending={busy} disabled={archived} onClick={prepare}>
          {published ? 'Review changes' : 'Save changes'}
        </SaveButton>
      )}
    </div>
  );
  const schedule =
    settings && campaign ? eventSchedule(campaign, settings) : null;
  const location = campaign
    ? publicEventLocation(campaign.eventLocation, campaign.event.venue)
    : undefined;
  const whenWhere = (() => {
    if (!campaign) return null;
    const venue = campaign.event.venue;
    if (!schedule?.startsAt) {
      const line = eventDateLine({ startsAt: null, endsAt: null, timeZone: null }, campaign.event, { wording: false });
      return [line, venue].filter(Boolean).join(' · ') || 'Add';
    }
    const zone = schedule.timeZone || 'UTC';
    const when = formatEventDate(eventClockInstant(schedule.startsAt, zone), zone, { short: true, zone: 'auto' });
    // On phones the place takes the line under the time rather than breaking inside its name.
    return venue ? (
      <>
        {when}
        <span className="v2m-when-place">
          <span aria-hidden="true"> · </span>
          {venue}
        </span>
      </>
    ) : (
      when
    );
  })();
  // The page's link and its date and place, which open their own editors; they show even when
  // the page settings below could not be read.
  const pageRows = view === 'page' && (
    <>
      {linkRow}
      {campaign && (
        <ValueRow
          aria-label="Edit date & location"
          aria-describedby="event-page-when-where"
          label="Date and location"
          value={<span id="event-page-when-where">{whenWhere}</span>}
          disabled={busy || archived || !onDetails}
          onClick={() => onDetails?.()}
        />
      )}
    </>
  );
  const cutoff = settings
    ? registrationCutoff(registration?.snapshot ?? null, settings)
    : null;
  const windowDay = (at: string) =>
    formatEventDate(Date.parse(at), schedule?.timeZone ?? settings?.timeZone ?? 'UTC', { short: true, timed: false });
  return (
    <div className="event-ticketing">
      <EventReadState
        busy={read.busy}
        error={read.error}
        hasData={!!draft}
        retry={() => void read.load(true)}
      />
      {error && (
        <div role="alert" className="event-product-error">
          {error}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() =>
              setRemove({
                label: 'Reload saved registration settings?',
                action: () => {
                  cache.rememberState(draftKey, null);
                  setDraft(null);
                  setSaved(null);
                  setError('');
                  void read.load(true);
                },
              })
            }
          >
            Reload saved settings
          </Button>
        </div>
      )}
      {notice && (
        <output className="event-product-notice">
          <Check size={14} />
          {notice}
        </output>
      )}
      {view === 'page' && onPublication && (
        <EventSection className="event-page-block v2m-publication">
          {(() => {
            const state = [
              registration?.state === 'open'
                ? 'Registration open'
                : registration?.state === 'closed'
                  ? 'Registration closed'
                  : 'Not published',
              saveState,
            ]
              .filter(Boolean)
              .join(' · ');
            // A published page's state opens its review: close, reopen or unpublish it there.
            return registration && registration.state !== 'draft' ? (
              <button
                type="button"
                className="v2m-publication-state"
                data-state={registration.state}
                disabled={archived || busy}
                aria-label={`${state}. ${registration.state === 'open' ? 'Close' : 'Reopen'} or unpublish`}
                onClick={onPublication}
              >
                {state}
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            ) : (
              <p className="v2m-publication-state" data-state={registration?.state ?? 'draft'}>
                {state}
              </p>
            );
          })()}
          {linkActions && <div className="v2m-link-actions">{linkActions}</div>}
        </EventSection>
      )}
      {!settings && pageRows && (
        <EventSection className="event-page-block">
          <ValueList>{pageRows}</ValueList>
        </EventSection>
      )}
      {settings && (
        <>
          <div className="event-ticketing-toolbar">
            <span>{pagePublication ? '' : saveState}</span>
            {saveActions}
          </div>
          <fieldset
            disabled={busy || archived}
            className="event-ticketing-fields"
          >
            {view === 'tickets' && (
              <EventSection>
                <ValueList className="event-ticket-list">
                  {!settings.tickets.length ? (
                    <ValueRow
                      icon={<Ticket />}
                      label="Free RSVP"
                      // Capacity has its own row while it is unlimited, so the ticket names only its price.
                      value={registration?.capacity ? 'Free · ' + registration.capacity + ' spots' : 'Free'}
                      onClick={() => setTicket({ ...newTicket(), name: 'Free RSVP' })}
                    />
                  ) : (
                    settings.tickets.map((t) => (
                      <ValueRow
                        key={t.id}
                        icon={<Ticket />}
                        label={t.name}
                        value={[
                          t.price ? formatMoney(t.price, settings.currency) : 'Free',
                          (draft?.counts[t.id] ?? 0) + (t.capacity ? ' of ' + t.capacity : '') + ' reserved',
                          t.hidden && 'Code required',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        onClick={() => setTicket(structuredClone(t))}
                      />
                    ))
                  )}
                  <ValueRow
                    icon={<Plus />}
                    label="Add ticket"
                    disabled={settings.tickets.length >= 20}
                    onClick={() => setTicket(newTicket())}
                  />
                  <ValueDisclosure
                    key={routeSection === 'registration' ? 'route' : 'list'}
                    id="registration"
                    icon={<CalendarClock />}
                    label="Registration window"
                    value={
                      // The row names the days; the exact times show once it opens.
                      (settings.opensAt ? 'Opens ' + windowDay(settings.opensAt) : 'Open') +
                      ' · ' +
                      (cutoff ? 'closes ' + windowDay(cutoff.at) : 'no end date')
                    }
                    defaultOpen={!!(settings.opensAt || settings.closesAt || settings.closedMessage || routeSection === 'registration')}
                  >
                    <div className="event-form-grid">
                      <TimeField
                        label="Opens"
                        value={settings.opensAt}
                        onChange={(opensAt) => change({ opensAt })}
                      />
                      <TimeField
                        label="Closes"
                        value={settings.closesAt}
                        onChange={(closesAt) => change({ closesAt })}
                      />
                    </div>
                    {cutoff && (
                      <p className="event-field-hint">
                        {`Effective registration cutoff${dirty ? ' after saving these settings' : ''}: ${scheduleTime(cutoff.at, schedule?.timeZone ?? settings.timeZone)} · ${cutoff.reason}.`}
                      </p>
                    )}
                    <label htmlFor="ticket-field-8">
                      Message when registration is closed
                      <Textarea
                        id="ticket-field-8"
                        value={settings.closedMessage}
                        maxLength={1000}
                        onChange={(e) =>
                          change({ closedMessage: e.target.value })
                        }
                      />
                    </label>
                  </ValueDisclosure>
                  {registration?.capacity == null && !settings.tickets.some((t) => t.capacity !== null) && (
                    // The waitlist and remaining counts mean nothing until a capacity exists; it is set in the page review.
                    <ValueRow icon={<Users />} label="Capacity" value="Unlimited" disabled={!onPublication} onClick={onPublication} />
                  )}
                </ValueList>
                {settings.tickets.some((t) => t.price > 0) && (
                <div className="event-product-form event-form-grid">
                    <label>
                      Currency
                      <select
                        aria-label="Currency"
                        value={settings.currency}
                        onChange={(e) =>
                          change({ currency: e.target.value as TicketCurrency })
                        }
                      >
                        {TICKET_CURRENCIES.map((c) => (
                          <option key={c} value={c}>
                            {c.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Refund policy
                      <select
                        aria-label="Refund policy"
                        value={settings.refundPolicy}
                        onChange={(e) =>
                          change({
                            refundPolicy: e.target
                              .value as TicketingSettings['refundPolicy'],
                          })
                        }
                      >
                        {Object.entries(REFUND_POLICIES).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                {settings.tickets.some((t) => t.price > 0) && (
                  <p className="event-field-hint">
                    Paid tickets require the organization’s Stripe connection
                    and enabled checkout. The organizer receives the sale and
                    pays Stripe processing fees. Listed prices are the buyer’s
                    total.
                  </p>
                )}
              </EventSection>
            )}
                {view === 'questions' && (
                  <EventSection
                    action={
                      <div className="event-inline-actions">
                        <Button
                          variant="ghost"
                          onPointerEnter={() =>
                            void import('./registration-form-copy').catch(
                              () => {},
                            )
                          }
                          onFocus={() =>
                            void import('./registration-form-copy').catch(
                              () => {},
                            )
                          }
                          onClick={() => setCopyForm(true)}
                        >
                          <Copy size={15} />
                          Copy from event
                        </Button>
                        <Button
                          variant="outline"
                          disabled={settings.questions.length >= 20}
                          onClick={() =>
                            setQuestion({
                              id: crypto.randomUUID(),
                              label: '',
                              type: 'text',
                              required: false,
                              options: [],
                              ticketIds: [],
                              condition: null,
                            })
                          }
                        >
                          <Plus size={15} />
                          Add question
                        </Button>
                      </div>
                    }
                  >
                    {!settings.questions.length ? (
                      <div className="event-ticket-list">
                        <div className="event-ticket-row" data-ghost="">
                          <span className="event-ticket-name">
                            <strong>Name and email</strong>
                            <small>Always asked</small>
                          </span>
                        </div>
                      </div>
                    ) : (
                      settings.questions.map((q) => (
                        <div className="event-ticket-row" key={q.id}>
                          <button
                            className="event-ticket-name"
                            onClick={() => setQuestion(structuredClone(q))}
                          >
                            <strong>{q.label}</strong>
                            <small>
                              {q.required ? 'Required' : 'Optional'}
                              {q.condition ? ' · Conditional' : ''}
                              {q.ticketIds.length ? ' · Selected tickets' : ''}
                            </small>
                          </button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={'Delete ' + q.label}
                            onClick={() =>
                              setRemove({
                                label: 'Delete this registration question?',
                                action: () =>
                                  change({
                                    questions: settings.questions
                                      .filter((x) => x.id !== q.id)
                                      .map((x) =>
                                        x.condition?.questionId === q.id
                                          ? { ...x, condition: null }
                                          : x,
                                      ),
                                  }),
                              })
                            }
                          >
                            <Trash2 size={15} />
                          </Button>
                        </div>
                      ))
                    )}
                  </EventSection>
                )}
                {view === 'agenda' && (
                  <div className="event-product-form event-agenda-form">
                    <EventSection
                      title="Agenda"
                      action={
                        <Button
                          variant="outline"
                          disabled={settings.agenda.length >= 40}
                          onClick={() =>
                            change({
                              agenda: [
                                ...settings.agenda,
                                {
                                  id: crypto.randomUUID(),
                                  time: '',
                                  title: '',
                                  description: '',
                                },
                              ],
                            })
                          }
                        >
                          <Plus size={15} />
                          Add agenda item
                        </Button>
                      }
                    >
                      {settings.agenda.map((item) => (
                        <div className="event-ticket-block" key={item.id}>
                          <div className="event-form-grid">
                            <label htmlFor={'ticket-field-2-' + item.id}>
                              Time
                              <Input
                                id={'ticket-field-2-' + item.id}
                                value={item.time}
                                maxLength={100}
                                placeholder="6:30 PM"
                                onChange={(e) =>
                                  change({
                                    agenda: settings.agenda.map((a) =>
                                      a.id === item.id
                                        ? { ...a, time: e.target.value }
                                        : a,
                                    ),
                                  })
                                }
                              />
                            </label>
                            <label htmlFor={'ticket-field-3-' + item.id}>
                              Title
                              <Input
                                id={'ticket-field-3-' + item.id}
                                value={item.title}
                                maxLength={200}
                                onChange={(e) =>
                                  change({
                                    agenda: settings.agenda.map((a) =>
                                      a.id === item.id
                                        ? { ...a, title: e.target.value }
                                        : a,
                                    ),
                                  })
                                }
                              />
                            </label>
                          </div>
                          <label htmlFor={'ticket-field-4-' + item.id}>
                            Description
                            <Textarea
                              id={'ticket-field-4-' + item.id}
                              value={item.description}
                              maxLength={1000}
                              onChange={(e) =>
                                change({
                                  agenda: settings.agenda.map((a) =>
                                    a.id === item.id
                                      ? { ...a, description: e.target.value }
                                      : a,
                                  ),
                                })
                              }
                            />
                          </label>
                          <Button
                            variant="ghost"
                            onClick={() =>
                              setRemove({
                                label: 'Remove this agenda item?',
                                action: () =>
                                  change({
                                    agenda: settings.agenda.filter(
                                      (a) => a.id !== item.id,
                                    ),
                                  }),
                              })
                            }
                          >
                            Remove item
                          </Button>
                        </div>
                      ))}
                    </EventSection>
                  </div>
                )}
                {view === 'page' && (
                  <div className="event-product-form">
                    <EventSection>
                      <ValueList>
                        {pageRows}
                        <ValueDisclosure
                          label="FAQ"
                          value={settings.faqs.length ? settings.faqs.length + (settings.faqs.length === 1 ? ' question' : ' questions') : ''}
                          defaultOpen={settings.faqs.length > 0}
                        >
                          {settings.faqs.map((item) => (
                          <div className="event-ticket-block" key={item.id}>
                            <label htmlFor={'ticket-field-5-' + item.id}>
                              Question
                              <Input
                                id={'ticket-field-5-' + item.id}
                                value={item.question}
                                maxLength={200}
                                onChange={(e) =>
                                  change({
                                    faqs: settings.faqs.map((a) =>
                                      a.id === item.id
                                        ? { ...a, question: e.target.value }
                                        : a,
                                    ),
                                  })
                                }
                              />
                            </label>
                            <label htmlFor={'ticket-field-6-' + item.id}>
                              Answer
                              <Textarea
                                id={'ticket-field-6-' + item.id}
                                value={item.answer}
                                maxLength={2000}
                                onChange={(e) =>
                                  change({
                                    faqs: settings.faqs.map((a) =>
                                      a.id === item.id
                                        ? { ...a, answer: e.target.value }
                                        : a,
                                    ),
                                  })
                                }
                              />
                            </label>
                            <Button
                              variant="ghost"
                              onClick={() =>
                                setRemove({
                                  label: 'Remove this FAQ?',
                                  action: () =>
                                    change({
                                      faqs: settings.faqs.filter(
                                        (a) => a.id !== item.id,
                                      ),
                                    }),
                                })
                              }
                            >
                              Remove FAQ
                            </Button>
                          </div>
                        ))}
                          <Button
                            variant="outline"
                            className="v2m-disclosure-add"
                            disabled={settings.faqs.length >= 20}
                            onClick={() =>
                              change({
                                faqs: [
                                  ...settings.faqs,
                                  {
                                    id: crypto.randomUUID(),
                                    question: '',
                                    answer: '',
                                  },
                                ],
                              })
                            }
                          >
                            <Plus size={15} />
                            Add question
                          </Button>
                        </ValueDisclosure>
                        <ValueDisclosure
                          label="Contact email"
                          value={settings.contactEmail.trim()}
                          defaultOpen={false}
                        >
                          <Input
                            id="ticket-field-7"
                            aria-label="Public contact email"
                            type="email"
                            placeholder="hello@example.com"
                            value={settings.contactEmail}
                            maxLength={254}
                            onChange={(e) =>
                              change({ contactEmail: e.target.value })
                            }
                          />
                        </ValueDisclosure>
                      </ValueList>
                      {registration?.snapshot && schedule?.startsAt && eventClockInstant(registration.snapshot.startsAt ?? '', registration.snapshot.timeZone ?? schedule.timeZone ?? 'UTC') !== eventClockInstant(schedule.startsAt, schedule.timeZone ?? 'UTC') && (
                        <p className="event-field-hint">
                          Published schedule:{' '}
                          {scheduleTime(registration.snapshot.startsAt ?? null, registration.snapshot.timeZone ?? schedule.timeZone)}
                        </p>
                      )}
                      {location && (
                        <a
                          className="event-location-link"
                          href={eventLocationUrl(location)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View selected pin on map
                        </a>
                      )}
                    </EventSection>
                    <EventSection title="Discovery">
                      <ValueList>
                        <ValueChoice
                          id="event-listing-visibility"
                          label="Visibility"
                          value={settings.listing}
                          disabled={busy || archived}
                          onValueChange={(listing) => change({ listing: listing as 'unlisted' | 'public' })}
                          items={[
                            { value: 'unlisted', label: 'Unlisted' },
                            { value: 'public', label: 'Public directory' },
                          ]}
                        />
                        <ValueChoice
                          id="event-listing-category"
                          label="Category"
                          value={settings.category}
                          disabled={busy || archived}
                          onValueChange={(category) => change({ category })}
                          renderValue={(category) => category || 'Add'}
                          items={[
                            { value: '', label: 'None' },
                            ...EVENT_CATEGORIES.map((c) => ({ value: c, label: c })),
                            ...(settings.category && !(EVENT_CATEGORIES as readonly string[]).includes(settings.category)
                              ? [{ value: settings.category, label: settings.category }]
                              : []),
                          ]}
                        />
                        <ValueDisclosure
                          label="Tags"
                          value={settings.tags.map((t) => t.trim()).filter(Boolean).join(', ')}
                          defaultOpen={false}
                        >
                          <Input
                            id="event-listing-tags"
                            aria-label="Tags"
                            placeholder="jazz, rooftop, live music"
                            maxLength={410}
                            value={settings.tags.join(',')}
                            onChange={(e) =>
                              change({
                                tags: e.target.value
                                  ? e.target.value.split(',')
                                  : [],
                              })
                            }
                          />
                        </ValueDisclosure>
                      </ValueList>
                    </EventSection>
                  </div>
                )}
                {view === 'tickets' && (
                  <div className="event-product-form">
                    {(registration?.capacity != null || settings.tickets.some((t) => t.capacity !== null)) && (
                      <EventSection title="Capacity and waitlist">
                        <ValueList>
                          <ValueRow
                            label={<Label htmlFor="ticket-waitlist">Accept a waitlist when full</Label>}
                            control={
                              <Switch
                                id="ticket-waitlist"
                                checked={settings.waitlistEnabled}
                                onCheckedChange={(waitlistEnabled) => change({ waitlistEnabled })}
                              />
                            }
                          />
                          {settings.waitlistEnabled && (
                            <ValueRow
                              label={<Label htmlFor="ticket-field-9">Waitlist limit</Label>}
                              control={
                                <Input
                                  id="ticket-field-9"
                                  className="v2m-row-number"
                                  type="number"
                                  inputMode="numeric"
                                  min={1}
                                  max={100000}
                                  placeholder="No limit"
                                  value={settings.waitlistLimit ?? ''}
                                  onChange={(e) =>
                                    change({
                                      waitlistLimit: e.target.value
                                        ? Number(e.target.value)
                                        : null,
                                    })
                                  }
                                />
                              }
                            />
                          )}
                          <ValueRow
                            label={<Label htmlFor="ticket-remaining">Show spots left</Label>}
                            control={
                              <Switch
                                id="ticket-remaining"
                                checked={settings.showRemaining}
                                onCheckedChange={(showRemaining) => change({ showRemaining })}
                              />
                            }
                          />
                        </ValueList>
                      </EventSection>
                    )}
                    <EventSection title="After registration">
                      <ValueList>
                        <ValueRow
                          label={<Label htmlFor="ticket-attendees">Ask every attendee’s name and answers</Label>}
                          control={
                            <Switch
                              id="ticket-attendees"
                              checked={settings.collectAttendees}
                              onCheckedChange={(collectAttendees) => change({ collectAttendees })}
                            />
                          }
                        />
                        <ValueRow
                          label={<Label htmlFor="ticket-edits">Guests can edit answers</Label>}
                          control={
                            <Switch
                              id="ticket-edits"
                              checked={settings.allowEdits}
                              onCheckedChange={(allowEdits) => change({ allowEdits })}
                            />
                          }
                        />
                        <ValueDisclosure
                          label="Confirmation message"
                          value={settings.confirmationMessage.trim() ? 'Written' : ''}
                          defaultOpen={!!settings.confirmationMessage.trim()}
                        >
                          <Textarea
                            id="ticket-field-10"
                            aria-label="Confirmation message"
                            value={settings.confirmationMessage}
                            maxLength={3000}
                            onChange={(e) =>
                              change({ confirmationMessage: e.target.value })
                            }
                          />
                        </ValueDisclosure>
                        <ValueDisclosure
                          label="Online link"
                          value={settings.onlineUrl.trim() && onlineHost(settings.onlineUrl)}
                          defaultOpen={!!settings.onlineUrl.trim()}
                        >
                          <Input
                            id="ticket-field-11"
                            aria-label="Online event link"
                            type="url"
                            placeholder="https://"
                            value={settings.onlineUrl}
                            maxLength={2000}
                            onChange={(e) =>
                              change({ onlineUrl: e.target.value })
                            }
                          />
                          <p className="event-field-hint">
                            Shown only in a confirmed guest’s private receipt. This does not create a meeting.
                          </p>
                        </ValueDisclosure>
                      </ValueList>
                    </EventSection>
                  </div>
                )}
          </fieldset>
        </>
      )}
      {copyForm && settings && (
        <Suspense
          fallback={<LoadingIndicator label="Loading registration questions" />}
        >
          <RegistrationFormCopy
            eventId={eventId}
            settings={settings}
            onClose={() => setCopyForm(false)}
            onApply={(questions) => {
              change({ questions });
              setCopyForm(false);
              setNotice(
                'Questions copied to your draft. Review and save your changes.',
              );
            }}
          />
        </Suspense>
      )}
      <TicketEditor
        value={ticket}
        currency={settings?.currency ?? 'cad'}
        onClose={() => setTicket(null)}
        onMoveUp={(() => {
          const index = settings?.tickets.findIndex((t) => t.id === ticket?.id) ?? -1;
          if (!settings || index < 1) return undefined;
          return () => {
            const tickets = [...settings.tickets];
            [tickets[index - 1], tickets[index]] = [tickets[index], tickets[index - 1]];
            change({ tickets });
            setTicket(null);
          };
        })()}
        onDelete={
          settings && ticket && settings.tickets.some((t) => t.id === ticket.id)
            ? () => {
                const t = ticket;
                setTicket(null);
                setRemove({
                  label: 'Delete ' + t.name + '?',
                  action: () =>
                    change({
                      tickets: settings.tickets.filter((x) => x.id !== t.id),
                      questions: settings.questions.map((q) => ({ ...q, ticketIds: q.ticketIds.filter((id) => id !== t.id) })),
                    }),
                });
              }
            : undefined
        }
        onSave={(value) => {
          if (!settings) return;
          change({
            tickets: settings.tickets.some((t) => t.id === value.id)
              ? settings.tickets.map((t) => (t.id === value.id ? value : t))
              : [...settings.tickets, value],
          });
          setTicket(null);
        }}
      />
      <QuestionEditor
        value={question}
        settings={settings}
        onClose={() => setQuestion(null)}
        onSave={(value) => {
          if (!settings) return;
          change({
            questions: settings.questions.some((q) => q.id === value.id)
              ? settings.questions.map((q) => (q.id === value.id ? value : q))
              : [...settings.questions, value],
          });
          setQuestion(null);
        }}
      />
      <EventConfirmation
        open={!!remove}
        title={remove?.label ?? 'Remove item?'}
        description="Unsaved changes affected by this action will be discarded. Your saved event is unchanged."
        action="Confirm"
        onClose={() => setRemove(null)}
        onConfirm={() => remove?.action()}
      />
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
      >
        <DialogContent className="event-product-dialog">
          <DialogHeader>
            <DialogTitle>Review registration settings</DialogTitle>
            <DialogDescription>
              {published
                ? 'These settings take effect on your live event page.'
                : 'These settings will appear when you publish the event page.'}{' '}
              Existing guest answers and ticket names remain saved.
            </DialogDescription>
          </DialogHeader>
          {review && (
            <div className="event-ticket-review">
              <p>
                <strong>
                  {review.settings.listing === 'public'
                    ? 'Public directory · Discoverable by everyone'
                    : 'Unlisted · People with the link'}
                </strong>
                {review.settings.category
                  ? ' · ' + review.settings.category
                  : ''}
              </p>
              <p>
                {review.settings.tickets.length || 1} ticket type
                {review.settings.tickets.length > 1 ? 's' : ''} ·{' '}
                {review.settings.questions.length} questions ·{' '}
                {review.settings.faqs.length} FAQs
              </p>
              {review.settings.tickets.map((t) => (
                <p key={t.id}>
                  <strong>{t.name}</strong> ·{' '}
                  {t.price
                    ? formatMoney(t.price, review.settings.currency)
                    : 'Free'}{' '}
                  · {t.capacity ?? 'Unlimited'} places ·{' '}
                  {t.hidden ? 'Access code required' : 'Public'}
                </p>
              ))}
              <details>
                <summary>Review all settings</summary>
                <TicketingReview settings={review.settings} />
              </details>
            </div>
          )}
          <div className="event-inline-actions">
            <Button variant="outline" onClick={() => setReview(null)}>
              Back
            </Button>
            <Button
              onClick={() => {
                const value = review;
                setReview(null);
                if (value) void save(value);
              }}
            >
              Update registration
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TicketingReview({ settings }: { settings: TicketingSettings }) {
  const when = (value: string | null) =>
    value ? formatLocalDate(value) : 'No limit';
  return (
    <div className="event-ticketing-review-details">
      {settings.tickets.map((ticket) => (
        <section key={ticket.id}>
          <h3>{ticket.name}</h3>
          <p>{ticket.description}</p>
          <dl>
            <dt>Price</dt>
            <dd>
              {ticket.price
                ? formatMoney(ticket.price, settings.currency)
                : 'Free'}
            </dd>
            {ticket.price > 0 && (
              <>
                <dt>Refund policy</dt>
                <dd>{REFUND_POLICIES[settings.refundPolicy]}</dd>
              </>
            )}
            <dt>Quantity per registration</dt>
            <dd>
              {ticket.minPerOrder}–{ticket.maxPerOrder}
            </dd>
            <dt>Registration</dt>
            <dd>
              {when(ticket.opensAt)} → {when(ticket.closesAt)}
            </dd>
            <dt>Check-in</dt>
            <dd>
              {when(ticket.checkInOpensAt)} → {when(ticket.checkInClosesAt)}
            </dd>
            {ticket.hidden && (
              <>
                <dt>Access code</dt>
                <dd>{ticket.accessCode}</dd>
              </>
            )}
          </dl>
        </section>
      ))}
      <section>
        <h3>Questions</h3>
        {settings.questions.map((q) => (
          <div key={q.id}>
            <strong>{q.label}</strong>
            <p>
              {q.required ? 'Required' : 'Optional'}
              {q.ticketIds.length ? ' · Selected ticket types' : ''}
              {q.condition ? ' · Conditional' : ''}
            </p>
            {q.options.length > 0 && <p>{q.options.join(' · ')}</p>}
          </div>
        ))}
      </section>
      <section>
        <h3>Public agenda</h3>
        {settings.agenda.map((a) => (
          <div key={a.id}>
            <strong>
              {a.time} · {a.title}
            </strong>
            <p>{a.description}</p>
          </div>
        ))}
      </section>
      <section>
        <h3>Public FAQs</h3>
        {settings.faqs.map((q) => (
          <div key={q.id}>
            <strong>{q.question}</strong>
            <p>{q.answer}</p>
          </div>
        ))}
      </section>
      <dl>
        <dt>Calendar</dt>
        <dd>
          {when(settings.startsAt)} → {when(settings.endsAt)}
        </dd>
        <dt>Public contact</dt>
        <dd>{settings.contactEmail || 'None'}</dd>
        <dt>Registration window</dt>
        <dd>
          {when(settings.opensAt)} → {when(settings.closesAt)}
        </dd>
        <dt>Closed message</dt>
        <dd>{settings.closedMessage || 'Default message'}</dd>
        <dt>Waitlist</dt>
        <dd>
          {settings.waitlistEnabled
            ? `Enabled · ${settings.waitlistLimit ?? 'Unlimited'} people`
            : 'Off'}
        </dd>
        <dt>Remaining quantities</dt>
        <dd>{settings.showRemaining ? 'Visible' : 'Hidden'}</dd>
        <dt>Guest editing</dt>
        <dd>{settings.allowEdits ? 'Allowed before check-in' : 'Off'}</dd>
        <dt>Attendee details</dt>
        <dd>
          {settings.collectAttendees
            ? 'Collect for every ticket'
            : 'Collect once per ticket type'}
        </dd>
        <dt>Confirmation message</dt>
        <dd>{settings.confirmationMessage || 'None'}</dd>
        <dt>Private online link</dt>
        <dd>{settings.onlineUrl || 'None'}</dd>
      </dl>
    </div>
  );
}
function newTicket(): TicketType {
  return {
    id: crypto.randomUUID(),
    name: '',
    description: '',
    price: 0,
    capacity: null,
    minPerOrder: 1,
    maxPerOrder: 10,
    opensAt: null,
    closesAt: null,
    hidden: false,
    accessCode: '',
    checkInOpensAt: null,
    checkInClosesAt: null,
  };
}

function TicketEditor({
  value,
  currency,
  onClose,
  onSave,
  onMoveUp,
  onDelete,
}: {
  value: TicketType | null;
  currency: TicketCurrency;
  onClose: () => void;
  onSave: (value: TicketType) => void;
  /** A saved ticket's order and removal live with the ticket, so its list row stays one value row. */
  onMoveUp?: () => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState(value),
    [error, setError] = useState(''),
    [price, setPrice] = useState(
      String((value?.price ?? 0) / currencyScale(currency)),
    );
  if (draft?.id !== value?.id) {
    setDraft(value);
    setError('');
    setPrice(String((value?.price ?? 0) / currencyScale(currency)));
  }
  const set = (patch: Partial<TicketType>) =>
    setDraft((v) => v && { ...v, ...patch });
  return (
    <Dialog
      open={!!value}
      onOpenChange={(open) => {
        if (!open) {
          setDraft(null);
          onClose();
        }
      }}
    >
      <DialogContent className="event-product-dialog">
        <DialogHeader>
          <DialogTitle>Ticket type</DialogTitle>
          <DialogDescription>
            Set the price, capacity and registration window.
          </DialogDescription>
        </DialogHeader>
        {draft && (
          <form
            className="event-product-form"
            onSubmit={(e) => {
              e.preventDefault();
              const amount = parseMoney(price, currency);
              if (amount === null) {
                setError(
                  'Enter a valid price in ' + currency.toUpperCase() + '.',
                );
                return;
              }
              const parsed = ticketTypeSchema.safeParse({
                ...draft,
                price: amount,
              });
              if (!parsed.success) setError(parsed.error.issues[0].message);
              else {
                onSave(parsed.data);
                setDraft(null);
              }
            }}
          >
            <label htmlFor="ticket-field-12">
              Name
              <Input
                id="ticket-field-12"
                value={draft.name}
                maxLength={100}
                required
                onChange={(e) => set({ name: e.target.value })}
              />
            </label>
            <label htmlFor="ticket-field-13">
              Description
              <Textarea
                id="ticket-field-13"
                value={draft.description}
                maxLength={1000}
                onChange={(e) => set({ description: e.target.value })}
              />
            </label>
            <label htmlFor="ticket-price">
              Price · {currency.toUpperCase()}
              <Input
                id="ticket-price"
                inputMode="decimal"
                value={price}
                required
                maxLength={12}
                onChange={(e) => setPrice(e.target.value)}
                aria-label={'Ticket price in ' + currency.toUpperCase()}
              />
            </label>
            <label htmlFor="ticket-field-14">
              Capacity
              <Input
                id="ticket-field-14"
                type="number"
                min={1}
                max={100000}
                placeholder="No separate limit"
                value={draft.capacity ?? ''}
                onChange={(e) =>
                  set({
                    capacity: e.target.value ? Number(e.target.value) : null,
                  })
                }
              />
            </label>
            <div className="event-form-grid">
              <label htmlFor="ticket-field-15">
                Minimum per registration
                <Input
                  id="ticket-field-15"
                  type="number"
                  min={1}
                  max={10}
                  value={draft.minPerOrder}
                  onChange={(e) => set({ minPerOrder: Number(e.target.value) })}
                />
              </label>
              <label htmlFor="ticket-field-16">
                Maximum per registration
                <Input
                  id="ticket-field-16"
                  type="number"
                  min={1}
                  max={10}
                  value={draft.maxPerOrder}
                  onChange={(e) => set({ maxPerOrder: Number(e.target.value) })}
                />
              </label>
            </div>
            <div className="event-form-grid">
              <TimeField
                label="Registration opens"
                value={draft.opensAt}
                onChange={(opensAt) => set({ opensAt })}
              />
              <TimeField
                label="Registration closes"
                value={draft.closesAt}
                onChange={(closesAt) => set({ closesAt })}
              />
            </div>
            <div className="event-form-grid">
              <TimeField
                label="Earliest check-in"
                value={draft.checkInOpensAt}
                onChange={(checkInOpensAt) => set({ checkInOpensAt })}
              />
              <TimeField
                label="Latest check-in"
                value={draft.checkInClosesAt}
                onChange={(checkInClosesAt) => set({ checkInClosesAt })}
              />
            </div>
            <Toggle
              checked={draft.hidden}
              onChange={(hidden) => set({ hidden })}
            >
              Require an access code to reveal this ticket
            </Toggle>
            {draft.hidden && (
              <label htmlFor="ticket-field-17">
                Access code
                <Input
                  id="ticket-field-17"
                  value={draft.accessCode}
                  required
                  maxLength={80}
                  autoComplete="off"
                  onChange={(e) => set({ accessCode: e.target.value })}
                />
              </label>
            )}
            {error && (
              <p role="alert" className="event-product-error">
                {error}
              </p>
            )}
            <footer>
              {onDelete && (
                <Button variant="ghost" type="button" className="v2m-danger-text" onClick={onDelete}>
                  Delete ticket
                </Button>
              )}
              {onMoveUp && (
                <Button variant="ghost" type="button" onClick={onMoveUp}>
                  Move up
                </Button>
              )}
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  setDraft(null);
                  onClose();
                }}
              >
                Cancel
              </Button>
              <Button type="submit">Add to draft</Button>
            </footer>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
function QuestionEditor({
  value,
  settings,
  onClose,
  onSave,
}: {
  value: RegistrationQuestion | null;
  settings?: TicketingSettings;
  onClose: () => void;
  onSave: (value: RegistrationQuestion) => void;
}) {
  const [draft, setDraft] = useState(value),
    [error, setError] = useState('');
  if (draft?.id !== value?.id) {
    setDraft(value);
    setError('');
  }
  const set = (patch: Partial<RegistrationQuestion>) =>
    setDraft((v) => v && { ...v, ...patch });
  const at = settings?.questions.findIndex((q) => q.id === draft?.id) ?? -1;
  const parents = (
    settings?.questions.slice(0, at < 0 ? undefined : at) ?? []
  ).filter((q) => !q.condition && ['single', 'multiple'].includes(q.type));
  const parent = parents.find((q) => q.id === draft?.condition?.questionId);
  return (
    <Dialog
      open={!!value}
      onOpenChange={(open) => {
        if (!open) {
          setDraft(null);
          onClose();
        }
      }}
    >
      <DialogContent className="event-product-dialog">
        <DialogHeader>
          <DialogTitle>Registration question</DialogTitle>
          <DialogDescription>
            Answers are private to the guest and the host.
          </DialogDescription>
        </DialogHeader>
        {draft && settings && (
          <form
            className="event-product-form"
            onSubmit={(e) => {
              e.preventDefault();
              const questions = settings.questions.some(
                (q) => q.id === draft.id,
              )
                ? settings.questions.map((q) => (q.id === draft.id ? draft : q))
                : [...settings.questions, draft];
              const parsed = ticketingSettingsSchema.safeParse({
                ...settings,
                questions,
              });
              if (!parsed.success) setError(parsed.error.issues[0].message);
              else {
                onSave(parsed.data.questions.find((q) => q.id === draft.id)!);
                setDraft(null);
              }
            }}
          >
            <label htmlFor="ticket-field-18">
              Question
              <Input
                id="ticket-field-18"
                value={draft.label}
                required
                maxLength={300}
                onChange={(e) => set({ label: e.target.value })}
              />
            </label>
            <label>
              Answer type
              <select
                aria-label="Answer type"
                value={draft.type}
                onChange={(e) =>
                  set({ type: e.target.value as RegistrationQuestion['type'] })
                }
              >
                <option value="text">Short answer</option>
                <option value="paragraph">Long answer</option>
                <option value="single">Choose one</option>
                <option value="multiple">Choose several</option>
                <option value="terms">Agree to terms</option>
              </select>
            </label>
            {['single', 'multiple'].includes(draft.type) && (
              <label htmlFor="ticket-field-19">
                Choices, one per line
                <Textarea
                  id="ticket-field-19"
                  value={draft.options.join('\n')}
                  onChange={(e) => set({ options: e.target.value.split('\n') })}
                />
              </label>
            )}
            <Toggle
              checked={draft.required}
              onChange={(required) => set({ required })}
            >
              Required
            </Toggle>
            {settings.tickets.length > 0 && (
              <fieldset className="event-question-tickets">
                <legend>Show for tickets</legend>
                {settings.tickets.map((t) => (
                  <Toggle
                    key={t.id}
                    checked={draft.ticketIds.includes(t.id)}
                    onChange={(checked) =>
                      set({
                        ticketIds: checked
                          ? [...draft.ticketIds, t.id]
                          : draft.ticketIds.filter((id) => id !== t.id),
                      })
                    }
                  >
                    {t.name}
                  </Toggle>
                ))}
              </fieldset>
            )}
            {parents.length > 0 && (
              <>
                <label>
                  Ask only after this question
                  <select
                    value={draft.condition?.questionId ?? ''}
                    onChange={(e) => {
                      const p = parents.find((q) => q.id === e.target.value);
                      set({
                        condition: p
                          ? { questionId: p.id, equals: p.options[0] }
                          : null,
                      });
                    }}
                  >
                    <option value="">Always ask</option>
                    {parents.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </label>
                {parent && (
                  <label>
                    When the answer is
                    <select
                      value={draft.condition?.equals}
                      onChange={(e) =>
                        set({
                          condition: {
                            questionId: parent.id,
                            equals: e.target.value,
                          },
                        })
                      }
                    >
                      {parent.options.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {error && (
              <p className="event-product-error" role="alert">
                {error}
              </p>
            )}
            <footer>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDraft(null);
                  onClose();
                }}
              >
                Cancel
              </Button>
              <Button type="submit">Add to draft</Button>
            </footer>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TicketCheckIn({
  eventId,
  archived,
}: {
  eventId: string;
  archived: boolean;
}) {
  const [code, setCode] = useState(''),
    [scanning, setScanning] = useState(false),
    [guest, setGuest] = useState<EventGuest | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const cache = useReadCache(),
    lock = useRef(false),
    codeInput = useRef<HTMLInputElement>(null);
  async function lookup(checkIn = false, scannedCode?: string, undo = false) {
    if (lock.current || archived) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const value = (scannedCode ?? code).trim().replace(/^irsal-ticket:/, '');
      const result = await api<EventGuest>(
        '/api/events/' + eventId + '/check-in',
        {
          method: 'POST',
          body: JSON.stringify({
            code: value,
            checkIn,
            undo,
            ...(checkIn || undo ? { revision: guest?.revision } : {}),
          }),
        },
      );
      setGuest(result);
      if (checkIn || undo) {
        cache.invalidatePrefix('/api/events/' + eventId + '/guests');
        cache.invalidate('/api/events/' + eventId + '/reports');
        cache.rememberState(
          'event-reports-version',
          (cache.peekState<number>('event-reports-version') ?? 0) + 1,
        );
      }
    } catch (cause) {
      setError((cause as Error).message);
      if (!checkIn) setGuest(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <EventSection title="Check in with a ticket">
      <div className="event-checkin-workspace">
        <QrCode size={32} strokeWidth={1.25} />
        <p>
          Scan a guest’s ticket or enter its code. Review the name before
          checking them in.
        </p>
        <Button
          variant="outline"
          disabled={archived || busy}
          onClick={() => setScanning(true)}
        >
          <QrCode size={16} /> Scan ticket
        </Button>
        {scanning && (
          <Suspense
            fallback={<LoadingIndicator label="Opening ticket scanner" />}
          >
            <TicketScanner
              onClose={() => setScanning(false)}
              onCode={(value) => {
                setScanning(false);
                setGuest(null);
                setCode(value);
                void lookup(false, value);
              }}
            />
          </Suspense>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookup();
          }}
        >
          <label htmlFor="checkin-code">Ticket code</label>
          <Input
            id="checkin-code"
            ref={codeInput}
            value={code}
            autoComplete="off"
            disabled={busy || archived}
            onChange={(e) => {
              setCode(e.target.value);
              setGuest(null);
            }}
            required
          />
          <Button type="submit" disabled={busy || archived || !code}>
            {busy ? 'Checking…' : 'Find ticket'}
          </Button>
        </form>
        {error && (
          <p className="event-product-error" role="alert">
            {error}
          </p>
        )}
        {guest && (
          <div className="event-ticket-result">
            <strong>{guest.admission?.name ?? guest.name}</strong>
            <span>
              {guest.ticketName || 'General admission'} ·{' '}
              {guest.admission
                ? '1 person'
                : `${guest.partySize} ${guest.partySize === 1 ? 'person' : 'people'}`}
            </span>
            <span>
              {(
                guest.admission
                  ? guest.admission.checkedInAt
                  : guest.checkedInAt
              )
                ? 'Already checked in'
                : guest.status === 'going'
                  ? 'Confirmed'
                  : guest.status === 'waitlist'
                    ? 'Waitlisted — no admission'
                    : 'Cancelled — no admission'}
            </span>
            {guest.status === 'going' &&
              !(guest.admission
                ? guest.admission.checkedInAt
                : guest.checkedInAt) && (
                <Button
                  disabled={busy || archived}
                  onClick={() => void lookup(true)}
                >
                  Check in{' '}
                  {guest.admission || guest.partySize === 1
                    ? 'guest'
                    : 'entire party'}
                </Button>
              )}
            {guest.status === 'going' &&
              (guest.admission
                ? guest.admission.checkedInAt
                : guest.checkedInAt) && (
                <Button
                  variant="outline"
                  disabled={busy || archived}
                  onClick={() => void lookup(false, undefined, true)}
                >
                  Undo check-in
                </Button>
              )}
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (lock.current) return;
                setCode('');
                setGuest(null);
                setError('');
                codeInput.current?.focus();
              }}
            >
              Next ticket
            </Button>
          </div>
        )}
      </div>
    </EventSection>
  );
}
function EventReports({
  eventId,
  slug,
}: {
  eventId: string;
  slug: string | null;
}) {
  const cache = useReadCache(),
    key = 'event-report-view:' + eventId;
  const location = useStudioLocation();
  const routeView = studioReportSectionSchema.safeParse(location.params.get('section'));
  const [savedView, setView] = useState<'attendance' | 'payments'>(
    () => cache.peekState<'attendance' | 'payments'>(key) ?? 'attendance',
  );
  const view = routeView.success ? routeView.data : savedView;
  const explicitView = routeView.success ? routeView.data : undefined;
  useEffect(() => {
    if (explicitView) cache.rememberState(key, explicitView);
  }, [cache, key, explicitView]);
  function prefetchPayments() {
    void import('./event-finance').catch(() => {});
    const filters =
      cache.peekState<FinanceFilters>('event-finance-filters:' + eventId) ??
      DEFAULT_FINANCE_FILTERS;
    const url =
      '/api/events/' +
      eventId +
      '/finance?' +
      new URLSearchParams({
        ...filters,
        page: '1',
        version: String(cache.peekState<number>('event-reports-version') ?? 0),
      });
    void cache.read(url, (sharedSignal) =>
      api(url, { signal: sharedSignal }),
    ).catch(() => {});
  }
  return (
    <>
      <div className="event-product-tabs ds-segmented v2m-tabs" role="tablist" aria-label="Reports">
        {(['attendance', 'payments'] as const).map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={view === id}
            tabIndex={view === id ? 0 : -1}
            onKeyDown={eventTabKeyDown}
            onPointerEnter={id === 'payments' ? prefetchPayments : undefined}
            onFocus={id === 'payments' ? prefetchPayments : undefined}
            onClick={() => {
              setView(id);
              cache.rememberState(key, id);
              openStudioView('guests', eventId === 'draft' ? '' : eventId, { ...location.query, view: 'reports', section: id });
            }}
          >
            {id === 'attendance' ? 'Attendance' : 'Ticket payments'}
          </button>
        ))}
      </div>
      <Suspense fallback={<LoadingIndicator label="Loading report" />}>
        {view === 'attendance' ? (
          <RegistrationReports eventId={eventId} slug={slug} />
        ) : (
          <EventFinance eventId={eventId} />
        )}
      </Suspense>
    </>
  );
}
type Report = {
  events: {
    id: string;
    label: string;
    registrations: number;
    people: number;
    checked_in: number;
  }[];
  tickets: {
    label: string;
    event: string;
    status: EventGuest['status'];
    people: number;
    checked_in: number;
  }[];
  sources: { label: string; registrations: number; people: number }[];
  /** Only posts whose own link brought at least one guest. */
  posts?: {
    id: string;
    event: string;
    platform: string;
    account: string;
    post_type: string;
    posted_at: string;
    going: number;
    checked_in: number;
  }[];
  daily: { date: string; registrations: number; people: number }[];
  /** The zone whose calendar days `daily` and the date filters use: the event's own. */
  timeZone?: string;
  generatedAt: string;
};
/** Every calendar day from the first to the last with activity, so bar spacing follows real time. */
function dailyChartDays(daily: readonly { date: string; registrations: number }[]) {
  if (!daily.length) return [];
  const counts = new Map(daily.map((day) => [day.date, day.registrations]));
  const first = Date.parse(daily[0].date + 'T00:00:00Z');
  const last = Date.parse(daily.at(-1)!.date + 'T00:00:00Z');
  const days = [];
  for (let at = Math.max(first, last - 365 * 86_400_000); at <= last; at += 86_400_000) {
    const date = new Date(at).toISOString().slice(0, 10);
    days.push({ date, registrations: counts.get(date) ?? 0 });
  }
  return days;
}

/** At least two weeks ending on the last active day, so a few early bars sit in time rather than filling the chart. */
function chartWindow(days: readonly { date: string; registrations: number }[]) {
  if (!days.length || days.length >= 14) return days;
  const last = Date.parse(days.at(-1)!.date + 'T00:00:00Z');
  const counts = new Map(days.map((day) => [day.date, day.registrations]));
  return Array.from({ length: 14 }, (_, index) => {
    const date = new Date(last - (13 - index) * 86_400_000).toISOString().slice(0, 10);
    return { date, registrations: counts.get(date) ?? 0 };
  });
}

/** The smallest 1, 2 or 5 step whose top line clears the peak. */
function chartScale(peak: number) {
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, peak)));
  const step = [1, 2, 5, 10].map((unit) => unit * magnitude).find((unit) => unit * 2 >= peak) ?? magnitude * 10;
  return step * 2;
}

function chartDay(date: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(
    Date.parse(date + 'T12:00:00Z'),
  );
}

const REPORT_SCOPES = { event: 'This event', organization: 'This organization', workspace: 'All my events' } as const;

function RegistrationReports({
  eventId,
  slug,
}: {
  eventId: string;
  slug: string | null;
}) {
  const cache = useReadCache();
  const filterKey = 'event-report-filters:' + eventId;
  const [filters, setFilters] = useState(
    () =>
      cache.peekState<{ scope: string; from: string; to: string }>(
        filterKey,
      ) ?? { scope: 'event', from: '', to: '' },
  );
  const query = new URLSearchParams({
    ...filters,
    version: String(cache.peekState<number>('event-reports-version') ?? 0),
  }).toString();
  const read = useCachedRead<Report>(
    '/api/events/' + eventId + '/reports?' + query,
  );
  function filter(patch: Partial<typeof filters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    cache.rememberState(filterKey, next);
  }
  const [source, setSource] = useState('instagram'),
    [notice, setNotice] = useState('');
  const data = read.data;
  // Until the report arrives, the viewer's own zone, so no zone is named.
  const zone = data?.timeZone ?? viewerZone();
  const daily = [...(data?.daily ?? [])].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const active = dailyChartDays(daily);
  const chart = chartWindow(active);
  const top = chartScale(Math.max(1, ...chart.map((day) => day.registrations)));
  const slot = Math.min(600 / Math.max(1, chart.length), 24);
  const ticks = chart.length > 1 ? [0, Math.floor((chart.length - 1) / 2), chart.length - 1] : [0];
  function exportReport() {
    if (!data) return;
    downloadEventFile(
      '\uFEFF' +
        [
          ['Event', 'Registrations', 'Confirmed people', 'Checked in'],
          ...data.events.map((r) => [
            r.label,
            r.registrations,
            r.people,
            r.checked_in,
          ]),
          [],
          ['Event', 'Ticket', 'Status', 'People', 'Checked in'],
          ...data.tickets.map((r) => [
            r.event,
            r.label,
            GUEST_STATUS_LABELS[r.status],
            r.people,
            r.checked_in,
          ]),
          [],
          ['Source', 'Registrations', 'Confirmed people'],
          ...data.sources.map((r) => [r.label, r.registrations, r.people]),
          [],
          ['Event', 'Post', 'Account', `Posted (${zone})`, 'Going', 'Checked in'],
          ...(data.posts ?? []).map((r) => [
            r.event,
            postLinkLabel(r.platform, r.post_type),
            r.account,
            localDay(Date.parse(r.posted_at), zone),
            r.going,
            r.checked_in,
          ]),
          [],
          [`Date (${zone})`, 'Registrations', 'People'],
          ...daily.map((r) => [r.date, r.registrations, r.people]),
        ]
          .map((row) => row.map(csvCell).join(','))
          .join('\r\n'),
      'registration-report.csv',
      'text/csv;charset=utf-8',
    );
  }
  return (
    <div className="event-registration-reports">
      <EventReadState
        busy={read.busy}
        error={read.error}
        hasData={!!data}
        retry={() => void read.load(true)}
      />
      <div className="v2m-title-actions">
        <Button variant="outline" disabled={!data} onClick={exportReport}>
          <Download size={15} />
          Export CSV
        </Button>
      </div>
      <EventSection>
        {data && (() => {
          const total = (field: 'registrations' | 'people' | 'checked_in') =>
            data.events.reduce((sum, event) => sum + event[field], 0);
          const people = total('people'), checkedIn = total('checked_in'), registrations = total('registrations');
          // One number leads: who came once anyone has, otherwise who is going.
          return (
            <div className={styles.reportLead}>
              <p>
                <ClimbingCount
                  id={`report:${eventId}:${filters.scope}:${checkedIn ? 'checked_in' : 'people'}`}
                  value={checkedIn || people}
                  phrase={checkedIn ? `${checkedIn} of ${people} checked in` : `${people} going`}
                />
                {/* Guests' door says it the same way: "1 of 2 in". */}
                <span aria-hidden="true">{checkedIn ? ` of ${people} in` : ' going'}</span>
              </p>
              {checkedIn > 0 && <ProgressTrack value={checkedIn} max={Math.max(people, checkedIn)} />}
              <small>{registrations === 1 ? '1 registration' : `${registrations} registrations`}</small>
            </div>
          );
        })()}
        <details className="v2m-value-disclosure" open={!!(filters.from || filters.to) || undefined}>
          <summary>
            <span>Scope</span>
            <span>
              {REPORT_SCOPES[filters.scope as keyof typeof REPORT_SCOPES] ?? 'This event'} ·{' '}
              {filters.from && filters.to
                ? `${filters.from} to ${filters.to}`
                : filters.from
                  ? `from ${filters.from}`
                  : filters.to
                    ? `through ${filters.to}`
                    : 'all time'}
            </span>
          </summary>
          <ValueList>
            <ValueChoice
              id="report-scope"
              label="Report scope"
              value={filters.scope}
              onValueChange={(scope) => filter({ scope })}
              items={Object.entries(REPORT_SCOPES).map(([value, label]) => ({ value, label }))}
            />
            <DateField
              mode="date"
              row={'Registered from' + zoneSuffix(zone)}
              label={'Registered from' + zoneSuffix(zone)}
              optional
              id="report-from"
              value={filters.from}
              onValueChange={(value) => filter({ from: value })}
            />
            <DateField
              mode="date"
              row={'Registered through' + zoneSuffix(zone)}
              label={'Registered through' + zoneSuffix(zone)}
              optional
              id="report-to"
              min={filters.from}
              value={filters.to}
              onValueChange={(value) => filter({ to: value })}
            />
          </ValueList>
        </details>
        {data && (
          <p className="v2m-updated">
            <span>Updated {momentLabel(data.generatedAt)}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Refresh report"
              disabled={read.busy}
              onClick={() => void read.load(true)}
            >
              <RefreshCw size={14} className={read.busy ? 'animate-spin' : ''} />
            </Button>
          </p>
        )}
        {data && filters.scope !== 'event' && (
          <div className="event-report-table">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th className="event-report-number">Registrations</th>
                  <th className="event-report-number">Confirmed people</th>
                  <th className="event-report-number">Checked in</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((event) => (
                  <tr key={event.id}>
                    <th>{event.label}</th>
                    <td className="event-report-number" data-ui-number>{event.registrations}</td>
                    <td className="event-report-number" data-ui-number>{event.people}</td>
                    <td className="event-report-number" data-ui-number>{event.checked_in}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data &&
          (data.tickets.length ? (
            <div className="event-report-table">
              <table>
                <thead>
                  <tr>
                    {filters.scope !== 'event' && <th>Event</th>}
                    <th>Ticket</th>
                    <th>Status</th>
                    <th className="event-report-number">People</th>
                    <th className="event-report-number">Checked in</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tickets.map((r, i) => (
                    <tr key={i}>
                      {filters.scope !== 'event' && <td>{r.event}</td>}
                      <th>{r.label}</th>
                      <td>{GUEST_STATUS_LABELS[r.status]}</td>
                      <td className="event-report-number" data-ui-number>{r.people}</td>
                      <td className="event-report-number" data-ui-number>{r.checked_in}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EventEmpty title="No registrations yet" />
          ))}
      </EventSection>
      {data && (
        <EventSection title="Daily registrations">
          {daily.length ? (
            <>
              <figure className="v2m-chart">
                <div className="v2m-chart-plot">
                  {[top, top / 2, 0].map((line) => (
                    <span key={line} className="v2m-chart-line" style={{ bottom: `${(100 * line) / top}%` }}>
                      <span className="ds-num">{line}</span>
                    </span>
                  ))}
                  <svg
                    className={styles.dailyChart}
                    viewBox={`0 0 ${chart.length * slot} 100`}
                    preserveAspectRatio="none"
                    aria-label={`Registrations by ${zoneSuffix(zone) ? zone + ' ' : ''}date. Exact values are in the table below.`}
                  >
                    <title>Daily registrations</title>
                    {chart.map((day, index) => {
                      if (!day.registrations) return null;
                      const height = (100 * day.registrations) / top;
                      return (
                        <rect
                          key={day.date}
                          x={index * slot + slot * 0.18}
                          y={100 - height}
                          width={slot * 0.64}
                          height={height}
                        >
                          <title>
                            {day.date}: {day.registrations} registrations
                          </title>
                        </rect>
                      );
                    })}
                  </svg>
                </div>
                <div className="v2m-chart-axis" aria-hidden="true">
                  {ticks.map((index) => (
                    <span
                      key={index}
                      className="ds-num"
                      style={{ left: `${(100 * (index + 0.5)) / chart.length}%` }}
                    >
                      {chartDay(chart[index].date)}
                    </span>
                  ))}
                </div>
              </figure>
              <details>
                <summary>Daily data table</summary>
                <div className="event-report-table">
                  <table>
                    <thead>
                      <tr>
                        <th>{'Date' + zoneSuffix(zone)}</th>
                        <th className="event-report-number">Registrations</th>
                        <th className="event-report-number">People</th>
                      </tr>
                    </thead>
                    <tbody>
                      {daily.map((row) => (
                        <tr key={row.date}>
                          <th>{row.date}</th>
                          <td className="event-report-number" data-ui-number>{row.registrations}</td>
                          <td className="event-report-number" data-ui-number>{row.people}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <p>No registrations in this period.</p>
          )}
        </EventSection>
      )}
      {!!data?.posts?.length && (
        <EventSection title="Posts">
          <div className="event-report-table">
            <table>
              <thead>
                <tr>
                  {filters.scope !== 'event' && <th>Event</th>}
                  <th>Post</th>
                  <th className="event-report-number">Going</th>
                  <th className="event-report-number">Checked in</th>
                </tr>
              </thead>
              <tbody>
                {data.posts.map((r) => (
                  <tr key={r.id}>
                    {filters.scope !== 'event' && <td>{r.event}</td>}
                    <th>
                      {postLinkLabel(r.platform, r.post_type)}
                      <small className={styles.reportPostMeta}>
                        {r.account} ·{' '}
                        {momentLabel(r.posted_at)}
                      </small>
                    </th>
                    <td className="event-report-number" data-ui-number>
                      {r.going || ''}
                    </td>
                    <td className="event-report-number" data-ui-number>
                      {r.checked_in || ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </EventSection>
      )}
      <EventSection title="Where guests registered">
        <p className="event-field-hint">
          Sources come from the link used at registration. They are not verified
          ad conversions or page visits.
        </p>
        {data && (
          <div className="event-report-table">
            <table>
              <thead>
                <tr>
                  <th>Source</th>
                  <th className="event-report-number">Registrations</th>
                  <th className="event-report-number">Confirmed people</th>
                </tr>
              </thead>
              <tbody>
                {data.sources.map((r) => (
                  <tr key={r.label}>
                    <th>{r.label}</th>
                    <td className="event-report-number" data-ui-number>{r.registrations}</td>
                    <td className="event-report-number" data-ui-number>{r.people}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {slug && (
          <form
            className="event-tracking-link"
            onSubmit={(e) => {
              e.preventDefault();
              void navigator.clipboard
                .writeText(
                  location.origin +
                    '/e/' +
                    slug +
                    '?ref=' +
                    encodeURIComponent(source),
                )
                .then(() => setNotice('Tracking link copied.'))
                .catch(() => setNotice('Could not copy. Please try again.'));
            }}
          >
            <label htmlFor="tracking-source">Link source</label>
            <Input
              id="tracking-source"
              value={source}
              pattern="[a-zA-Z0-9._-]+"
              maxLength={80}
              required
              onChange={(e) => setSource(e.target.value)}
            />
            <Button variant="outline" type="submit">
              <Copy size={15} />
              Copy tracking link
            </Button>
            {notice && <output>{notice}</output>}
          </form>
        )}
      </EventSection>
    </div>
  );
}
