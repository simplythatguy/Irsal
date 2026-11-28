'use client';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, Users } from 'lucide-react';
import type { PublicEvent, RsvpReceipt } from '@/lib/event-operations';
import type { OrderReceipt } from '@/lib/event-orders';
import { api } from '@/lib/client';
import { publicPageState, type GuestRegistration } from '@/lib/event-page-state';
import {
  acceptPublicInvitation,
  declinePublicInvitation,
  readPublicInvitation,
  type PublicInvitation,
} from '@/lib/event-invitation-client';
import { LoadingIndicator } from '@/components/loading-indicator';
import { TicketRecovery } from '@/components/events/ticket-recovery';
import { AttendeeTicket } from '@/components/events/attendee-ticket';
import { eventCalendarHref, hasEventCalendar } from '@/components/events/arrival-guide';
import {
  publicMoreItems,
  publicShareUrl,
  PublicEventView,
} from '@/components/event-page/public-event-view';
import { EventResultCard, EventSheet } from '@/components/event-page/event-sheet';
import { SuccessCheck } from '@/components/ui/success-check';
import { useEventDateLine } from '@/components/event-page/use-event-date-line';
import { wrapBeforeSeparators } from '@/lib/moment-label';
import { EventMoreMenu } from '@/components/event-page/event-more-menu';
import { hasLegacyRsvp, LegacyRsvp } from '@/components/event-page/legacy-rsvp';
import type { OrderReceiptOrigin } from '@/components/events/order-checkout';

const OrderCheckout = lazy(() =>
  import('@/components/events/order-checkout').then((module) => ({
    default: module.OrderCheckout,
  })),
);

type Registration = {
  status: GuestRegistration;
  checkedIn: boolean;
};

const fromOrder = (receipt: OrderReceipt): Registration => ({
  status:
    receipt.status === 'pending'
      ? 'pending_payment'
      : receipt.status === 'mixed'
        ? 'going'
        : receipt.status,
  checkedIn: receipt.items.some((item) =>
    item.admissions.some((person) => !!person.checkedInAt),
  ),
});
const fromRsvp = (receipt: RsvpReceipt): Registration => ({
  status: receipt.status,
  checkedIn: receipt.checkedIn || !!receipt.checkedInCount,
});

type Sheet = null | 'checkout' | 'success' | 'waitlisted' | 'recover';
type Flow = 'order' | 'legacy';

const INVITATION = /^[A-Za-z0-9_-]{16,256}$/;

export function PublicEventPage({
  slug,
  initialEvent = null,
  initialDateLine,
}: {
  slug: string;
  initialEvent?: PublicEvent | null;
  /** The server's own date line for `initialEvent`, printed until hydration finishes. */
  initialDateLine?: string;
}) {
  const [event, setEvent] = useState<PublicEvent | null>(initialEvent),
    [loadError, setLoadError] = useState('');
  const [flow, setFlow] = useState<Flow | null>(null);
  const [registration, setRegistration] = useState<Registration | null>(null),
    [ticketReceipt, setTicketReceipt] = useState<RsvpReceipt | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [cancelRequest, setCancelRequest] = useState(0);
  const [invitation, setInvitation] = useState<PublicInvitation | null>(null),
    [invitationBusy, setInvitationBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  const [now] = useState(() => Date.now());
  const dateLine = wrapBeforeSeparators(useEventDateLine(event, initialDateLine));
  const invitationToken = useRef(''),
    invitationRequest = useRef(''),
    invitationCapability = useRef(''),
    lastStatus = useRef<GuestRegistration>('none');

  useEffect(() => {
    let active = true;
    void api<PublicEvent>('/api/events/public/' + encodeURIComponent(slug))
      .then((data) => {
        if (!active) return;
        setEvent(data);
        document.title = data.title + ' · Irsal';
      })
      .catch((cause: Error) => {
        if (!active) return;
        if ((cause as Error & { status?: number }).status === 404) setEvent(null);
        setLoadError(cause.message);
      });
    queueMicrotask(() => {
      if (!active) return;
      setFlow(hasLegacyRsvp(slug) ? 'legacy' : 'order');
      const token = new URLSearchParams(location.hash.slice(1)).get('invitation') ?? '';
      if (!INVITATION.test(token)) return;
      invitationToken.current = token;
      // An unavailable or rejected invitation falls back to the ordinary page.
      readPublicInvitation(slug, token)
        .then((value) => {
          if (active && value.status === 'pending') setInvitation(value);
        })
        .catch(() => undefined);
    });
    return () => {
      active = false;
    };
  }, [slug]);

  function follow(next: Registration, celebrate: boolean) {
    const previous = lastStatus.current;
    lastStatus.current = next.status;
    setRegistration(next);
    if (!celebrate && !(previous === 'pending_payment' && next.status !== 'pending_payment'))
      return;
    if (next.status === 'going') setSheet('success');
    else if (next.status === 'waitlist') setSheet('waitlisted');
    else if (next.status === 'pending_payment') setSheet('checkout');
  }
  // A private confirmation link is the guest's way back to their ticket, so it opens it.
  function openRestored(next: Registration) {
    if (next.status === 'going' || next.status === 'pending_payment') setSheet('checkout');
  }
  function onOrder(receipt: OrderReceipt, origin: OrderReceiptOrigin) {
    const next = fromOrder(receipt);
    follow(next, origin === 'submitted' || origin === 'returned');
    if (origin === 'restored') openRestored(next);
  }

  async function respond(accept: boolean) {
    const token = invitationToken.current;
    if (!token || invitationBusy) return;
    setInvitationBusy(true);
    setError('');
    invitationRequest.current ||= crypto.randomUUID();
    invitationCapability.current ||= Array.from(
      crypto.getRandomValues(new Uint8Array(32)),
      (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
    try {
      if (accept) {
        const result = await acceptPublicInvitation(slug, token, {
          requestId: invitationRequest.current,
          manageToken: invitationCapability.current,
        });
        const receipt = result.registration;
        // The accepted invitation becomes an ordinary RSVP; its confirmation
        // link replaces the invitation token as the guest's way back.
        history.replaceState(
          null,
          '',
          location.pathname + location.search + '#confirmation=' + invitationCapability.current,
        );
        setInvitation(null);
        setTicketReceipt(receipt);
        follow(fromRsvp(receipt), true);
      } else {
        await declinePublicInvitation(slug, token, { requestId: invitationRequest.current });
        setInvitation(null);
        setNotice('Invitation declined.');
      }
      invitationRequest.current = '';
      invitationCapability.current = '';
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setInvitationBusy(false);
    }
  }

  if (!event)
    return (
      <main className="public-event-page ep-scope" data-theme="light">
        <PublicHeader />
        {loadError ? (
          <section className="public-event-unavailable">
            <h1>Event unavailable</h1>
            <p>{loadError}</p>
            <button className="ep-outline" onClick={() => location.reload()}>
              Try again
            </button>
          </section>
        ) : (
          <LoadingIndicator label="Opening event" page />
        )}
      </main>
    );

  const state = publicPageState(event, now, {
    registration: registration?.status ?? 'none',
    checkedIn: !!registration?.checkedIn,
    invitation: invitation
      ? { inviterName: invitation.inviterName, note: invitation.note }
      : null,
  });
  const cancel = () => {
    setCancelRequest((n) => n + 1);
    setSheet('checkout');
  };
  const more = publicMoreItems(event, {
    onShareLink: () => {
      const url = publicShareUrl(event);
      if (navigator.share)
        void navigator.share({ title: event.title, url }).catch(() => undefined);
      else
        void navigator.clipboard
          .writeText(url)
          .then(() => setNotice('Link copied.'))
          .catch(() => setError('Copy the address in your browser to share this event.'));
    },
    ...(!registration || registration.status === 'none' || registration.status === 'cancelled'
      ? { onFindTicket: () => setSheet('recover') }
      : {}),
    ...(state.more.cancelRegistration ? { onCancelRegistration: cancel } : {}),
    ...(state.more.leaveWaitlist ? { onLeaveWaitlist: cancel } : {}),
  });
  const main = state.main;
  const openMain = () => {
    if (!main) return;
    if (main.kind === 'accept') return void respond(true);
    if (main.kind === 'more_from_organizer') {
      location.href = event.organizerSlug ? '/o/' + event.organizerSlug : '/events';
      return;
    }
    setSheet('checkout');
  };
  const checkoutTitle =
    registration?.status === 'going'
      ? 'My ticket'
      : registration?.status === 'pending_payment'
        ? 'Your order'
        : registration?.status === 'waitlist'
          ? 'Waitlist'
          : registration?.status === 'cancelled'
            ? 'Registration'
            : event.title;

  return (
    <main className="public-event-page ep-scope" data-theme="light">
      <PublicHeader />
      {loadError && (
        <div className="public-event-error" role="alert">
          Couldn’t refresh availability. Your last loaded event is still here.
          <button className="ep-ghost" onClick={() => location.reload()}>
            Try again
          </button>
        </div>
      )}
      <PublicEventView
        slug={slug}
        event={event}
        dateLine={dateLine}
        status={state.status}
        actions={
          <>
            {main && (
              <button
                type="button"
                className="ep-primary"
                disabled={main.kind === 'accept' && invitationBusy}
                onClick={openMain}
              >
                {main.label}
              </button>
            )}
            {state.beside === 'decline' ? (
              <button
                type="button"
                className="ep-outline"
                disabled={invitationBusy}
                onClick={() => void respond(false)}
              >
                Decline
              </button>
            ) : (
              <EventMoreMenu items={more} />
            )}
          </>
        }
        afterActions={
          <>
            {error && (
              <p className="public-event-error" role="alert">
                {error}
              </p>
            )}
            {notice && <output className="public-event-notice">{notice}</output>}
          </>
        }
      />
      <EventSheet
        open={sheet === 'checkout'}
        onClose={() => setSheet(null)}
        title={checkoutTitle}
        subtitle={checkoutTitle === event.title ? dateLine : undefined}
        label={checkoutTitle === event.title ? 'Register' : undefined}
      >
        <div id="event-tickets" className="public-event-rsvp">
          {ticketReceipt ? (
            <AttendeeTicket event={event} receipt={ticketReceipt} />
          ) : flow === 'legacy' ? (
            <LegacyRsvp
              event={event}
              slug={slug}
              cancelRequest={cancelRequest}
              onRetry={() => setSheet('checkout')}
              onReceipt={(receipt, origin) => {
                const next = fromRsvp(receipt);
                follow(next, origin === 'submitted');
                if (origin === 'restored') openRestored(next);
              }}
            />
          ) : flow === 'order' ? (
            <Suspense fallback={<LoadingIndicator label="Opening registration" />}>
              <OrderCheckout
                key={slug}
                event={event}
                onEvent={setEvent}
                cancelRequest={cancelRequest}
                active={sheet === 'checkout'}
                onResume={() => setSheet('checkout')}
                onReceipt={onOrder}
              />
            </Suspense>
          ) : null}
        </div>
      </EventSheet>
      <EventSheet open={sheet === 'success'} onClose={() => setSheet(null)} title="You’re in" size="card">
        <EventResultCard
          tone="confirmed"
          mark={<SuccessCheck size={event.cover ? 40 : 56} />}
          title="You’re in."
          line={[event.title, dateLine].filter(Boolean).join('\n')}
          poster={event.cover}
        >
          {/* Every success card ends on its filled step, at the right. */}
          {hasEventCalendar(event) && (
            <a className="ep-outline" href={eventCalendarHref(event)}>
              Add to calendar
            </a>
          )}
          <button type="button" className="ep-primary" onClick={() => setSheet('checkout')}>
            View ticket
          </button>
        </EventResultCard>
      </EventSheet>
      <EventSheet
        open={sheet === 'waitlisted'}
        onClose={() => setSheet(null)}
        title="You’re on the waitlist"
        size="card"
      >
        <EventResultCard
          tone="waitlist"
          mark={<Users size={26} />}
          title="You’re on the waitlist"
          line="The host can offer you a spot."
        >
          <button type="button" className="ep-primary" onClick={() => setSheet(null)}>
            Done
          </button>
        </EventResultCard>
      </EventSheet>
      <EventSheet open={sheet === 'recover'} onClose={() => setSheet(null)} title="Find my ticket">
        <TicketRecovery key={event.slug} slug={event.slug} open={sheet === 'recover'} />
      </EventSheet>
      <footer className="public-event-footer">
        <Link href="/">
          Made with Irsal <ArrowUpRight size={14} />
        </Link>
      </footer>
    </main>
  );
}

function PublicHeader() {
  return (
    <header className="public-event-brand">
      <Link href="/" aria-label="Irsal home">
        <Image src="/irsal-icon.png" width={24} height={24} alt="" />
      </Link>
      <Link href="/events">Explore events</Link>
    </header>
  );
}
