'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronRight, MoreHorizontal } from 'lucide-react';
import type { Campaign } from '@/lib/document';
import { useCachedRead } from '@/hooks/use-cached-read';
import { api } from '@/lib/client';
import { formatEventDate } from '@/lib/moment-label';
import { eventLocationUrl } from '@/lib/event-location';
import type { TicketingRecord } from '@/lib/event-ticketing';
import { eventSchedule, registrationCutoff } from '@/lib/event-schedule';
import { eventClockInstant, publicEventDate } from '@/lib/event-dates';
import { formatMoney } from '@/lib/event-money';
import { canvasesFor, eventPosterCanvas } from '@/lib/canvases';
import { posterImageSource } from '@/lib/image-design';
import { eventPageDetails, type EventRegistration } from '@/lib/event-operations';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { DateText } from '@/components/ui/date-text';
import { ValueList, ValueRow } from '@/components/ui/value-row';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { EventReadState, EventArtwork } from './event-product-ui';
import { useReadCache, useSessionImage } from './read-cache';
import { EventConfirmation } from './event-confirmation';
import { SuccessCheck } from '@/components/ui/success-check';
import { LinkField } from './link-field';
import { ValueChoice } from './choice-select';
import styles from './publish-review.module.css';

type Listing = TicketingRecord['settings']['listing'];

/** "Sat 14 Nov · 8:00–11:00 PM", naming the zone only when its clock differs from the viewer's. */
function reviewDateLine(startsAt: string | null | undefined, endsAt: string | null | undefined, zone: string | null | undefined) {
  const timeZone = zone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const start = startsAt ? eventClockInstant(startsAt, timeZone) : NaN;
  if (!Number.isFinite(start)) return '';
  const end = endsAt ? eventClockInstant(endsAt, timeZone) : NaN;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone });
  if (Number.isFinite(end) && day.format(end) !== day.format(start))
    return formatEventDate(start, timeZone, { short: true }) + ' – ' + formatEventDate(end, timeZone, { short: true, zone: 'auto' });
  return formatEventDate(start, timeZone, { end, short: true, zone: 'auto' });
}

/** The publish moment: the poster lifts, a tick draws, then the link and the next step. */
function PublishedCard({
  campaign,
  canvasId,
  url,
  onShare,
  onDone,
}: {
  campaign: Campaign;
  canvasId: string;
  url: string;
  onShare: () => void;
  onDone: () => void;
}) {
  const title = campaign.event.title || campaign.name;
  const poster = canvasesFor(campaign).find((canvas) => canvas.id === canvasId);
  const light = useSessionImage(poster ? posterImageSource(poster.document, poster.format) : undefined);
  return (
    <div className={styles.published}>
      <span className={styles.publishedArt + (light ? ' ds-poster-glow' : '')}>
        {light && (
          // oxlint-disable-next-line next/no-img-element
          <img className="ds-poster-glow-light" src={light} alt="" aria-hidden="true" />
        )}
        {canvasId && <EventArtwork campaign={campaign} canvasId={canvasId} className={styles.publishedPoster} />}
        <SuccessCheck size={32} className={styles.publishedTick} />
      </span>
      <DialogTitle className={styles.publishedTitle}>Event published.</DialogTitle>
      <p className={styles.publishedLine}>{title} is live.</p>
      <LinkField url={url} />
      <div className={styles.publishedActions}>
        <a className={buttonVariants({ variant: 'outline' })} href={url} target="_blank" rel="noreferrer" onClick={onDone}>
          View page
        </a>
        <Button onClick={onShare}>Share</Button>
      </div>
    </div>
  );
}

/** Manage → Page's publication review, opened as one sheet over the current screen. */
export function EventPublicationReview({
  campaign,
  open = true,
  onClosed,
  onClose,
  onDetails,
  onTickets,
  onSaved,
  onShare,
}: {
  campaign: Campaign;
  /** False while the review plays its exit; it stays mounted until `onClosed`. */
  open?: boolean;
  onClosed?: () => void;
  onClose: () => void;
  onDetails: () => void;
  /** Opens Manage → Tickets; the review closes first. */
  onTickets?: () => void;
  onSaved: (next: EventRegistration) => void;
  /** After a first publication, shows the "Event published" card instead of calling onSaved. */
  onShare?: () => void;
}) {
  const cache = useReadCache();
  const url = '/api/events/' + campaign.id + '/registration';
  const registration = useCachedRead<EventRegistration>(url, campaign.revision > 0);
  if (!registration.data)
    return (
      <Dialog
        open={open}
        onOpenChange={(next) => !next && onClose()}
        onOpenChangeComplete={(next) => !next && onClosed?.()}
      >
        <DialogContent className="event-product-dialog ds-flow-sheet">
          <DialogTitle>{campaign.event.title || campaign.name}</DialogTitle>
          <EventReadState
            busy={!registration.error}
            error={registration.error}
            hasData={false}
            retry={() => void registration.load(true)}
          />
        </DialogContent>
      </Dialog>
    );
  return (
    <RegistrationEditor
      campaign={campaign}
      value={registration.data}
      open={open}
      onClosed={onClosed}
      onClose={onClose}
      onDetails={onDetails}
      onTickets={onTickets}
      onShare={onShare}
      onSaved={(next) => {
        cache.remember(url, next);
        onSaved(next);
      }}
    />
  );
}

export function RegistrationEditor({
  campaign,
  value,
  open,
  onClosed,
  onClose,
  onDetails,
  onTickets = onDetails,
  onSaved,
  onShare,
}: {
  campaign: Campaign;
  value: EventRegistration;
  open: boolean;
  onClosed?: () => void;
  onClose: () => void;
  onDetails: () => void;
  onTickets?: () => void;
  onSaved: (next: EventRegistration) => void;
  onShare?: () => void;
}) {
  const cache = useReadCache();
  const draftKey = 'event-registration-editor:' + campaign.id;
  const ticketingUrl = '/api/events/' + campaign.id + '/ticketing';
  const retained = cache.peekState<{ capacity: string; canvasId: string; listing?: Listing }>(
    draftKey,
  );
  const ticketing = useCachedRead<TicketingRecord>(ticketingUrl, open);
  const posters = canvasesFor(campaign).filter(
    (c) => !!posterImageSource(c.document, c.format),
  );
  const eventPosterId = eventPosterCanvas(campaign)?.id;
  const savedCanvasId =
    posters.find(
      (c) =>
        posterImageSource(c.document, c.format) ===
        '/api/assets/' + value.snapshot?.coverAssetId,
    )?.id ??
    eventPosterId ??
    posters.at(-1)?.id ??
    '';
  // The poster chosen with Use this is what the next publication shows, as a reviewed change.
  const chosenCanvasId =
    campaign.poster && campaign.poster.canvasId === eventPosterId ? eventPosterId : undefined;
  const savedCapacity = value.capacity?.toString() ?? '';
  const [capacity, setCapacity] = useState(retained?.capacity ?? savedCapacity),
    [canvasId, setCanvasId] = useState(retained?.canvasId ?? chosenCanvasId ?? savedCanvasId),
    [listingChoice, setListingChoice] = useState<Listing | null>(retained?.listing ?? null);
  const savedListing = ticketing.data?.settings.listing ?? 'unlisted';
  const listing = listingChoice ?? savedListing;
  const [confirmation, setConfirmation] = useState<'closed' | 'draft' | null>(
    null,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [reviewedScope, setReviewedScope] = useState(''),
    [published, setPublished] = useState<EventRegistration | null>(null);
  useEffect(() => {
    if (open)
      cache.rememberState(draftKey, {
        capacity,
        canvasId,
        ...(listingChoice ? { listing: listingChoice } : {}),
      });
  }, [open, cache, draftKey, capacity, canvasId, listingChoice]);
  const unsaved =
    capacity !== savedCapacity ||
    canvasId !== savedCanvasId ||
    (listingChoice !== null && listingChoice !== savedListing);
  const schedule = ticketing.data
    ? eventSchedule(campaign, ticketing.data.settings)
    : null;
  const publicDetails = {
    ...eventPageDetails(campaign),
    ...(schedule
      ? {
          ...schedule,
          ...publicEventDate(schedule.startsAt, schedule.timeZone ?? 'UTC'),
        }
      : {}),
  };
  const cutoff = ticketing.data
    ? registrationCutoff(publicDetails, {
        ...ticketing.data.settings,
        endsAt: publicDetails.endsAt,
      })
    : null;
  const reviewScope = JSON.stringify({
    details: publicDetails,
    capacity,
    canvasId,
    listing,
    eventId: campaign.id,
    revision: campaign.revision,
    registrationRevision: value.revision,
    ticketingRevision: ticketing.data?.revision,
  });
  const reviewed = reviewedScope === reviewScope;
  const listingBlocked =
    listing === 'public' && !(publicDetails.startsAt && publicDetails.endsAt);
  const lock = useRef(false);
  const complete =
    !!publicDetails.title?.trim() &&
    !!campaign.event.date?.trim() &&
    !!campaign.event.venue?.trim();
  const dateLine =
    reviewDateLine(publicDetails.startsAt, publicDetails.endsAt, publicDetails.timeZone) ||
    [campaign.event.date, campaign.event.time].filter(Boolean).join(' · ');
  const currency = ticketing.data?.settings.currency ?? 'CAD';
  const visibleTickets = ticketing.data?.settings.tickets.filter((ticket) => !ticket.hidden) ?? [];
  const prices = visibleTickets.map((ticket) => ticket.price);
  const lowest = prices.length ? Math.min(...prices) : 0;
  const tickets = !ticketing.data
    ? 'Loading…'
    : visibleTickets.length > 1
      ? `${visibleTickets.length} tickets · ${lowest ? 'from ' + formatMoney(lowest, currency) : 'from Free'}`
      : lowest
        ? `${visibleTickets[0].name} · ${formatMoney(lowest, currency)}`
        : 'Free';
  async function save(state: EventRegistration['state']) {
    if (
      lock.current ||
      (state === 'open' &&
        (!reviewed || !complete || !ticketing.data || listingBlocked))
    )
      return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      let ticketingRevision = ticketing.data?.revision;
      if (
        state === 'open' &&
        ticketing.data &&
        listing !== ticketing.data.settings.listing
      ) {
        const saved = await api<TicketingRecord>(ticketingUrl, {
          method: 'PUT',
          body: JSON.stringify({
            revision: ticketing.data.revision,
            settings: { ...ticketing.data.settings, listing },
          }),
        });
        cache.remember(ticketingUrl, saved);
        ticketingRevision = saved.revision;
      }
      const next = await api<EventRegistration>(
        '/api/events/' + campaign.id + '/registration',
        {
          method: 'PUT',
          body: JSON.stringify({
            revision: value.revision,
            designRevision: campaign.revision,
            ticketingRevision,
            state,
            capacity: capacity === '' ? null : Number(capacity),
            canvasId: canvasId || null,
          }),
        },
      );
      cache.rememberState(draftKey, null);
      cache.invalidate(ticketingUrl);
      if (onShare && state === 'open' && value.state === 'draft') {
        cache.remember('/api/events/' + campaign.id + '/registration', next);
        setPublished(next);
      } else onSaved(next);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const changed = () => setReviewedScope('');
  const open_ = (go: () => void) => () => {
    onClose();
    go();
  };
  const blocker = !publicDetails.title?.trim()
    ? 'Add an event name to publish.'
    : !campaign.event.date?.trim() && !campaign.event.venue?.trim()
      ? 'Add a date and a place to publish.'
      : !campaign.event.date?.trim()
        ? 'Add a date to publish.'
        : !campaign.event.venue?.trim()
          ? 'Add a place to publish.'
          : listingBlocked
            ? 'Public events need an end time.'
            : ticketing.error
              ? 'Tickets could not load.'
              : null;
  if (published && onShare)
    return (
      <Dialog
        open={open}
        onOpenChange={(next) => !next && onClose()}
        onOpenChangeComplete={(next) => !next && onClosed?.()}
      >
        <DialogContent className="event-product-dialog ds-flow-sheet">
          <PublishedCard
            campaign={campaign}
            canvasId={canvasId}
            url={location.origin + '/e/' + (published.publicSlug ?? published.slug)}
            onDone={onClose}
            onShare={() => {
              onClose();
              onShare();
            }}
          />
        </DialogContent>
      </Dialog>
    );
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !busy) onClose();
        }}
        onOpenChangeComplete={(next) => !next && onClosed?.()}
      >
        <DialogContent className={'event-product-dialog ds-flow-sheet ' + styles.review}>
          <header className={styles.header}>
            {canvasId && <EventArtwork campaign={campaign} canvasId={canvasId} className={styles.poster} />}
            <DialogTitle className={styles.title}>{publicDetails.title || 'Untitled event'}</DialogTitle>
            {publicDetails.organizer && <p className={styles.host}>{publicDetails.organizer}</p>}
          </header>
          <form
            id="event-publish-review"
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void save('open');
            }}
          >
            <ValueList>
              <ValueRow
                label="Date"
                value={campaign.event.date?.trim() ? <DateText>{dateLine}</DateText> : 'Add a date'}
                tone={!campaign.event.date?.trim() || listingBlocked ? 'needs' : undefined}
                onClick={open_(onDetails)}
              />
              <ValueRow
                label="Place"
                value={campaign.event.venue?.trim() || 'Add a place'}
                tone={campaign.event.venue?.trim() ? undefined : 'needs'}
                onClick={open_(onDetails)}
              />
              {publicDetails.location && (
                <ValueRow
                  label="Exact spot"
                  value={`${publicDetails.location.lat.toFixed(6)}, ${publicDetails.location.lng.toFixed(6)}`}
                  href={eventLocationUrl(publicDetails.location)}
                  target="_blank"
                  rel="noreferrer"
                  title="View selected pin on map"
                />
              )}
              {cutoff && (
                <ValueRow
                  label="Registration closes"
                  value={reviewDateLine(cutoff.at, null, publicDetails.timeZone)}
                  onClick={open_(onTickets)}
                />
              )}
              <ValueRow label="Tickets" value={tickets} onClick={open_(onTickets)} />
              {/* The row pattern, edited in place: its value in value ink with a chevron, and the
                  label focuses the number. */}
              <ValueRow
                className={styles.capacityRow}
                label={<label htmlFor="event-capacity">Capacity</label>}
                control={
                  <>
                    <Input
                      id="event-capacity"
                      className={styles.capacity}
                      aria-label="Capacity"
                      type="number"
                      inputMode="numeric"
                      min={Math.max(1, value.registered)}
                      max={100000}
                      placeholder="Unlimited"
                      value={capacity}
                      onChange={(e) => {
                        setCapacity(e.target.value);
                        changed();
                      }}
                      disabled={busy}
                    />
                    <ChevronRight className="ds-value-row-chevron" aria-hidden="true" />
                  </>
                }
              />
              <ValueChoice
                label="Poster"
                value={canvasId}
                onValueChange={(next) => {
                  setCanvasId(next);
                  changed();
                }}
                disabled={busy}
                items={[{ value: '', label: 'No poster' }, ...posters.map((poster) => ({ value: poster.id, label: poster.name }))]}
                renderValue={(chosen) =>
                  chosen ? <EventArtwork campaign={campaign} canvasId={chosen} className={styles.posterValue} /> : 'No poster'
                }
              />
              <ValueChoice
                label="Visibility"
                value={listing}
                onValueChange={(next) => {
                  setListingChoice(next as Listing);
                  changed();
                }}
                disabled={busy || !ticketing.data}
                items={[
                  { value: 'unlisted', label: 'Unlisted' },
                  { value: 'public', label: 'Public' },
                ]}
              />
              {publicDetails.description && (
                <ValueRow label="About" value={publicDetails.description} onClick={open_(onDetails)} />
              )}
              {publicDetails.website && <ValueRow label="Website" value={publicDetails.website} onClick={open_(onDetails)} />}
            </ValueList>
            <label className={styles.consent} htmlFor="event-publish-consent">
              <Checkbox
                id="event-publish-consent"
                checked={reviewed}
                onCheckedChange={(checked) => setReviewedScope(checked ? reviewScope : '')}
                required
              />
              I’ve reviewed these details and want them to be public.
            </label>
            {error && (
              <p className="event-product-error" role="alert">
                {error}
              </p>
            )}
          </form>
          <footer className="ds-sheet-footer">
            <p className={styles.footerLine} data-blocked={blocker ? '' : undefined} role={blocker ? 'status' : undefined}>
              {blocker ?? 'Name, date, place, poster and tickets go on a public page.'}
            </p>
            {value.state !== 'draft' && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button type="button" variant="ghost" size="icon" />}
                  aria-label="Event page options"
                  disabled={busy}
                >
                  <MoreHorizontal size={17} />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem disabled={busy} onClick={() => setConfirmation('closed')}>
                    Close registration
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={busy} onClick={() => setConfirmation('draft')}>
                    Unpublish page
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {unsaved && (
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
            )}
            <Button
              type="submit"
              form="event-publish-review"
              className={styles.publish}
              disabled={busy || !reviewed || !complete || !ticketing.data || listingBlocked}
            >
              {busy ? 'Publishing…' : value.state === 'draft' ? 'Publish' : 'Publish changes'}
            </Button>
          </footer>
        </DialogContent>
      </Dialog>
      <EventConfirmation
        open={confirmation !== null}
        title={confirmation === 'closed' ? 'Close registration?' : 'Unpublish this event page?'}
        description={
          confirmation === 'closed'
            ? 'The published details stay visible and new RSVPs stop. Your guest list stays saved.'
            : 'The public link will stop working. Your guest list stays saved.'
        }
        action={confirmation === 'closed' ? 'Close registration' : 'Unpublish page'}
        destructive={confirmation === 'draft'}
        onClose={() => setConfirmation(null)}
        onConfirm={() => {
          if (confirmation) void save(confirmation);
        }}
      />
    </>
  );
}
