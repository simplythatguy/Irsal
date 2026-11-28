'use client';
import { useEffect, useRef, useState } from 'react';
import {
  formatMoney,
  refundRequestInputSchema,
  refundRequestLabel,
  type OrderPayment,
  type RefundRequestInput,
} from '@/lib/event-money';

export function AttendeeRefundRequest({
  payment,
  busy,
  onRequest,
}: {
  payment: OrderPayment;
  busy: boolean;
  onRequest: (value: RefundRequestInput) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false),
    [reason, setReason] = useState(''),
    [pending, setPending] = useState<RefundRequestInput | null>(null),
    [error, setError] = useState('');
  const lock = useRef(false);
  const key = 'event-refund-request:' + payment.id;
  const balance = payment.amount - payment.refunded;
  const hasPending = payment.requests.some(
    (r) =>
      r.state === 'requested' ||
      (r.state === 'submitted' &&
        ['pending', 'unknown'].includes(r.refundState ?? '')),
  );
  const canRequest =
    payment.state === 'paid' &&
    balance > 0 &&
    !hasPending &&
    payment.refundPending === 0 &&
    payment.requests.length < 10;
  const acknowledged =
    !!pending && payment.requests.some((r) => r.id === pending.requestId);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const result = refundRequestInputSchema.safeParse(
          JSON.parse(sessionStorage.getItem(key) ?? 'null'),
        );
        if (result.success) {
          if (payment.requests.some((r) => r.id === result.data.requestId)) {
            sessionStorage.removeItem(key);
          } else {
            setPending(result.data);
            setReason(result.data.reason);
            setEditing(true);
          }
        }
      } catch {
        /* The private request can still be retried in this tab. */
      }
    });
    return () => {
      active = false;
    };
  }, [key, payment.requests]);
  useEffect(() => {
    if (acknowledged) {
      try {
        sessionStorage.removeItem(key);
      } catch {
        /* No stored request. */
      }
    }
  }, [acknowledged, key]);
  return (
    <section className="public-refund-requests" aria-label="Refund requests">
      {payment.requests.map((request) => (
        <article key={request.id}>
          <strong>
            {request.state === 'requested' && balance === 0
              ? 'Payment fully refunded'
              : refundRequestLabel(request)}
          </strong>
          <p>
            {formatMoney(request.amount, payment.currency)} requested ·{' '}
            {new Date(request.createdAt).toLocaleDateString()}
          </p>
          <p className="refund-request-message">{request.reason}</p>
          {request.withinPolicy === false && (
            <p className="public-event-disclosure">
              Outside the standard refund policy. The organizer can review
              exceptions.
            </p>
          )}
          {request.refundAmount !== null && (
            <p>
              {request.refundState === 'succeeded' ? 'Issued' : 'Refund amount'}
              : {formatMoney(request.refundAmount, payment.currency)}
            </p>
          )}
          {request.response && (
            <div className="refund-request-reply">
              <strong>Organizer’s reply</strong>
              <p className="refund-request-message">{request.response}</p>
            </div>
          )}
          {request.state === 'requested' && balance > 0 && (
            <p className="public-event-disclosure">
              Your tickets remain valid. Check this confirmation for the
              organizer’s response. No email is sent.
            </p>
          )}
        </article>
      ))}
      {canRequest && (!editing || acknowledged) && (
        <button
          type="button"
          className="public-event-secondary"
          disabled={busy}
          onClick={() => {
            setPending(null);
            setReason('');
            setEditing(true);
            setError('');
          }}
        >
          Request a refund
        </button>
      )}
      {editing && !acknowledged && (canRequest || !!pending) && (
        <form
          className="public-event-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || lock.current) return;
            const value =
              pending ??
              refundRequestInputSchema.parse({
                requestId: crypto.randomUUID(),
                revision: payment.revision,
                amount: balance,
                reason,
              });
            setPending(value);
            lock.current = true;
            setError('');
            try {
              sessionStorage.setItem(key, JSON.stringify(value));
            } catch {
              /* In-memory retry retains its identity. */
            }
            try {
              await onRequest(value);
            } catch (cause) {
              setError((cause as Error).message);
              const status = (cause as { status?: number }).status;
              if (status && status >= 400 && status < 500) {
                setPending(null);
                try {
                  sessionStorage.removeItem(key);
                } catch {
                  /* Nothing persisted. */
                }
              }
            } finally {
              lock.current = false;
            }
          }}
        >
          <h3>
            Request {formatMoney(pending?.amount ?? balance, payment.currency)}
          </h3>
          <label>
            Reason for your request
            <textarea
              required
              minLength={5}
              maxLength={1500}
              value={reason}
              disabled={busy || !!pending}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <p className="public-event-disclosure">
            The organizer reviews this request. Submitting it does not refund
            your payment or cancel your tickets.
          </p>
          {pending && (
            <p className="public-event-disclosure">
              This request has not been confirmed here. Retry the same request
              or refresh your confirmation.
            </p>
          )}
          <div className="public-order-actions">
            {!pending && (
              <button
                type="button"
                className="public-event-secondary"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="public-event-primary"
              disabled={busy || reason.trim().length < 5}
            >
              {busy
                ? 'Saving request…'
                : pending
                  ? 'Retry request'
                  : 'Submit refund request'}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="public-event-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
