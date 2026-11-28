'use client';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { PublicEvent, RsvpReceipt } from '@/lib/event-operations';
import { api } from '@/lib/client';
import type { RegistrationAnswers } from '@/lib/event-ticketing';
import { LoadingIndicator } from '@/components/loading-indicator';
import { RegistrationQuestions } from '@/components/events/registration-questions';
import { AttendeeTicket } from '@/components/events/attendee-ticket';
import type { MoreMenuItem } from './event-more-menu';

const AttendeeHub = lazy(() =>
  import('@/components/events/attendee-hub').then((module) => ({ default: module.AttendeeHub })),
);
const AttendeeSessions = lazy(() =>
  import('@/components/events/attendee-sessions').then((module) => ({
    default: module.AttendeeSessions,
  })),
);

type Attempt = {
  requestId: string;
  manageToken: string;
  name: string;
  email: string;
  partySize: number;
  website: string;
  ticketId?: string;
  accessCode?: string;
  answers?: RegistrationAnswers;
  trackingSource?: string;
  via?: string;
};

export type LegacyReceiptOrigin = 'restored' | 'submitted' | 'updated';

export const legacyPendingKey = (slug: string) => 'event-rsvp-pending:' + slug;

/**
 * Original RSVP confirmations (`#confirmation=`) and unacknowledged RSVP
 * attempts saved before orders existed. New registrations use OrderCheckout.
 */
export function LegacyRsvp({
  event,
  slug,
  onReceipt,
  onRetry,
  cancelRequest,
}: {
  event: PublicEvent;
  slug: string;
  onReceipt: (receipt: RsvpReceipt, origin: LegacyReceiptOrigin) => void;
  onRetry: () => void;
  cancelRequest: number;
}) {
  const [receipt, setReceipt] = useState<RsvpReceipt | null>(null),
    [manageToken, setManageToken] = useState(''),
    [pending, setPending] = useState<Attempt | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [cancelReview, setCancelReview] = useState(false);
  const [editing, setEditing] = useState(false),
    [editName, setEditName] = useState(''),
    [editAnswers, setEditAnswers] = useState<RegistrationAnswers>({});
  const lock = useRef(false),
    heading = useRef<HTMLHeadingElement>(null);
  const report = useRef({ onReceipt, onRetry });
  useEffect(() => {
    report.current = { onReceipt, onRetry };
  });
  useEffect(() => {
    if (cancelRequest) queueMicrotask(() => setCancelReview(true));
  }, [cancelRequest]);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const token = new URLSearchParams(location.hash.slice(1)).get('confirmation') ?? '';
      if (/^[a-f0-9]{64}$/.test(token)) {
        setManageToken(token);
        setBusy(true);
        void api<RsvpReceipt>('/api/events/public/' + slug + '/manage', {
          method: 'POST',
          body: JSON.stringify({ manageToken: token }),
        })
          .then((data) => {
            if (!active) return;
            setReceipt(data);
            report.current.onReceipt(data, 'restored');
          })
          .catch((cause: Error) => {
            if (active) setError(cause.message);
          })
          .finally(() => {
            if (active) setBusy(false);
          });
        return;
      }
      try {
        const stored = sessionStorage.getItem(legacyPendingKey(slug));
        const value = stored ? (JSON.parse(stored) as Attempt) : null;
        if (value?.requestId && value.manageToken) {
          setPending(value);
          report.current.onRetry();
        }
      } catch {
        /* Storage can be unavailable. In-memory retries remain exact. */
      }
    });
    return () => {
      active = false;
    };
  }, [slug]);
  async function run(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const retry = () =>
    run(async () => {
      if (!pending) return;
      const value = pending;
      try {
        const result = await api<RsvpReceipt>('/api/events/public/' + slug, {
          method: 'POST',
          body: JSON.stringify(value),
        });
        setReceipt(result);
        setManageToken(value.manageToken);
        setPending(null);
        history.replaceState(null, '', location.pathname + '#confirmation=' + value.manageToken);
        sessionStorage.removeItem(legacyPendingKey(slug));
        report.current.onReceipt(result, 'submitted');
      } catch (cause) {
        const status = (cause as Error & { status?: number }).status;
        if (status && status >= 400 && status < 500 && status !== 429) {
          setPending(null);
          try {
            sessionStorage.removeItem(legacyPendingKey(slug));
          } catch {
            /* No persistent store. */
          }
        }
        throw cause;
      }
    });
  const manage = (body: Record<string, unknown>, done: string) =>
    run(async () => {
      const result = await api<RsvpReceipt>('/api/events/public/' + slug + '/manage', {
        method: 'POST',
        body: JSON.stringify({ manageToken, ...body }),
      });
      setReceipt(result);
      setCancelReview(false);
      setEditing(false);
      if (done) setNotice(done);
      report.current.onReceipt(result, 'updated');
    });
  const menu: MoreMenuItem[] = receipt
    ? [
        {
          label: 'Copy private link',
          onSelect: () =>
            void run(async () => {
              try {
                await navigator.clipboard.writeText(
                  location.origin + location.pathname + '#confirmation=' + manageToken,
                );
                setNotice('Private confirmation link copied.');
              } catch {
                throw new Error('Copy the address in your browser to save this confirmation.');
              }
            }),
        },
        ...(receipt.allowEdits
          ? [
              {
                label: 'Edit my registration',
                onSelect: () => {
                  setEditName(receipt.name);
                  setEditAnswers(
                    Object.fromEntries((receipt.answers ?? []).map((a) => [a.id, a.value])),
                  );
                  setEditing(true);
                },
              },
            ]
          : []),
        ...(receipt.status !== 'cancelled' && !receipt.checkedIn && !receipt.checkedInCount
          ? [
              {
                label: receipt.status === 'waitlist' ? 'Leave waitlist' : 'Cancel registration',
                danger: true,
                onSelect: () => setCancelReview(true),
              },
            ]
          : []),
      ]
    : [];
  const status = (
    <>
      {error && (
        <p className="public-event-error" role="alert">
          {error}
        </p>
      )}
      {notice && <output className="public-event-notice">{notice}</output>}
    </>
  );
  if (receipt)
    return (
      <div className="public-order-checkout">
        <h2
          ref={heading}
          tabIndex={-1}
          aria-live="polite"
          className={receipt.status === 'going' ? 'public-sr-only' : undefined}
        >
          {receipt.status === 'going'
            ? 'You’re on the list.'
            : receipt.status === 'waitlist'
              ? 'You’re on the waitlist.'
              : 'RSVP cancelled'}
        </h2>
        {receipt.status === 'cancelled' && (
          <p>Your RSVP has been cancelled. Contact the host if your plans change again.</p>
        )}
        <AttendeeTicket event={event} receipt={receipt} menuItems={menu} />
        {receipt.status === 'going' && manageToken && (
          <Suspense fallback={<LoadingIndicator label="Opening attendee hub" />}>
            <AttendeeHub slug={event.slug} capability={{ kind: 'rsvp', manageToken }} />
          </Suspense>
        )}
        {receipt.status === 'going' && manageToken && (
          <Suspense fallback={<LoadingIndicator label="Opening your agenda" />}>
            <AttendeeSessions slug={event.slug} capability={{ kind: 'rsvp', manageToken }} />
          </Suspense>
        )}
        <p className="public-event-confirmation-note">
          Anyone with this page’s private link can manage your place.
        </p>
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void manage(
                { revision: receipt.revision, update: { name: editName, answers: editAnswers } },
                'Registration details updated.',
              );
            }}
          >
            <label htmlFor="rsvp-edit-name">Your name</label>
            <input
              id="rsvp-edit-name"
              value={editName}
              maxLength={150}
              required
              disabled={busy}
              onChange={(e) => setEditName(e.target.value)}
            />
            <RegistrationQuestions
              questions={receipt.questions ?? event.ticketing?.questions ?? []}
              ticketId={receipt.ticketId ?? undefined}
              answers={editAnswers}
              onChange={setEditAnswers}
              disabled={busy}
            />
            <button className="public-event-primary" disabled={busy}>
              Save details
            </button>
            <button
              type="button"
              className="public-event-quiet"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Cancel editing
            </button>
          </form>
        )}
        {cancelReview && receipt.status !== 'cancelled' && (
          <div className="public-event-cancel">
            <p>Cancel this RSVP for your entire party?</p>
            <button
              className="public-event-danger"
              disabled={busy}
              onClick={() => void manage({ cancel: true }, '')}
            >
              {busy ? 'Cancelling…' : 'Cancel my RSVP'}
            </button>
            <button
              className="public-event-quiet"
              disabled={busy}
              onClick={() => setCancelReview(false)}
            >
              Keep my place
            </button>
          </div>
        )}
        {status}
      </div>
    );
  if (manageToken)
    return (
      <div className="public-order-checkout">
        <h2>Your confirmation</h2>
        {busy ? (
          <LoadingIndicator label="Finding your RSVP" />
        ) : (
          <p>Use the original confirmation link to manage your place. Contact the host if you need help.</p>
        )}
        {status}
      </div>
    );
  if (pending)
    return (
      <form
        className="public-order-checkout"
        onSubmit={(e) => {
          e.preventDefault();
          void retry();
        }}
      >
        <p>
          {pending.name} · {pending.email}
        </p>
        <output className="public-event-disclosure">
          Your last attempt is saved. Retry to safely check its result.
        </output>
        <button className="public-event-primary" type="submit" disabled={busy}>
          {busy ? 'Saving your place…' : 'Retry my RSVP'}
        </button>
        {status}
      </form>
    );
  return null;
}

export function hasLegacyRsvp(slug: string) {
  if (/(?:^|&)confirmation=[a-f0-9]{64}(?:&|$)/.test(location.hash.slice(1))) return true;
  try {
    return !!sessionStorage.getItem(legacyPendingKey(slug));
  } catch {
    return false;
  }
}
