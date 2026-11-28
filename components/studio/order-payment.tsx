'use client';
import { useId, useRef, useState } from 'react';
import { api } from '@/lib/client';
import {
  currencyScale,
  formatMoney,
  parseMoney,
  REFUND_POLICIES,
  refundRequestLabel,
  type RefundRequest,
  type OrderPayment,
} from '@/lib/event-money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { EventConfirmation } from './event-confirmation';

type Refund = {
  action: 'refund';
  requestId: string;
  revision: number;
  amount: number;
  cancelTickets: boolean;
  reason: 'requested_by_customer' | 'duplicate' | 'fraudulent';
  attendeeRequest?: { id: string; revision: number; response: string };
};
type Decline = {
  action: 'decline_request';
  attendeeRequestId: string;
  requestRevision: number;
  response: string;
};
export function OrderPaymentControls({
  value,
  eventId,
  orderId,
  canCancelTickets,
  onChanged,
}: {
  value: OrderPayment;
  eventId: string;
  orderId: string;
  canCancelTickets: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false),
    [amount, setAmount] = useState(''),
    [cancelTickets, setCancelTickets] = useState(false),
    [reason, setReason] = useState<Refund['reason']>('requested_by_customer');
  const [selectedRequest, setSelectedRequest] = useState<RefundRequest | null>(
      null,
    ),
    [reply, setReply] = useState(''),
    [declining, setDeclining] = useState(false),
    [declineReview, setDeclineReview] = useState<Decline | null>(null);
  const [review, setReview] = useState<Refund | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false),
    balance = value.amount - value.refunded;
  const replyId = useId();
  async function act(input: { action: 'refresh' } | Refund | Decline) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await api('/api/events/' + eventId + '/orders/' + orderId + '/payment', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      setReview(null);
      setEditing(false);
      setDeclining(false);
      setSelectedRequest(null);
      setDeclineReview(null);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      try {
        await onChanged();
      } finally {
        lock.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <section className="event-order-payment" aria-label="Payment">
      {!value.fulfilled &&
        value.items.map((item, index) => (
          <p className="event-field-hint" key={index}>
            {item.quantity} × {item.name} ·{' '}
            {formatMoney(item.quantity * item.price, value.currency)}
          </p>
        ))}
      <div className="event-order-payment-total">
        <div>
          <h3>Payment</h3>
          <span>
            {value.mode === 'test'
              ? 'Stripe test mode'
              : 'Organizer’s Stripe account'}
          </span>
        </div>
        <strong>{formatMoney(value.amount, value.currency)}</strong>
      </div>
      <dl className="event-order-payment-facts">
        {value.pricing && (
          <>
            <dt>Subtotal</dt>
            <dd>{formatMoney(value.pricing.subtotal, value.currency)}</dd>
            <dt>
              {value.pricing.label || 'Discount'}
              {value.pricing.code ? ' · ' + value.pricing.code : ''}
            </dt>
            <dd>−{formatMoney(value.pricing.discount, value.currency)}</dd>
            <dt>Order total</dt>
            <dd>{formatMoney(value.pricing.total, value.currency)}</dd>
          </>
        )}
        <dt>Status</dt>
        <dd>
          {value.state === 'paid'
            ? value.refunded === value.amount
              ? 'Refunded'
              : value.refunded > 0
                ? 'Partially refunded'
                : 'Paid'
            : {
                creating: 'Creating checkout',
                open: 'Awaiting payment',
                processing: 'Payment pending',
                expired: 'Checkout expired',
                failed: 'Checkout failed',
              }[value.state]}
        </dd>
        <dt>Refunded</dt>
        <dd>{formatMoney(value.refunded, value.currency)}</dd>
        {value.refundPending > 0 && (
          <>
            <dt>Refund pending</dt>
            <dd>{formatMoney(value.refundPending, value.currency)}</dd>
          </>
        )}
      </dl>
      <p className="event-field-hint">{REFUND_POLICIES[value.refundPolicy]}</p>
      {value.requests.map((request) => (
        <article className="event-refund-request" key={request.id}>
          <h4>
            {request.state === 'requested' && balance === 0
              ? 'Payment fully refunded'
              : refundRequestLabel(request)}
          </h4>
          <p className="event-field-hint">
            {formatMoney(request.amount, value.currency)} requested ·{' '}
            {new Date(request.createdAt).toLocaleDateString()}
          </p>
          <p className="refund-request-message">{request.reason}</p>
          {request.policyDeadline && (
            <p className="event-field-hint">
              Policy deadline:{' '}
              {new Date(request.policyDeadline).toLocaleString()}
            </p>
          )}
          {request.withinPolicy === false && (
            <p className="event-field-hint">
              Outside the standard policy. Review any exceptions before
              deciding.
            </p>
          )}
          {request.response && (
            <p className="refund-request-message">
              Your reply: {request.response}
            </p>
          )}
          {balance > 0 &&
            (request.state === 'requested' ||
              request.refundState === 'failed') &&
            !editing &&
            !declining && (
              <div className="event-inline-actions">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || value.refundPending > 0}
                  onClick={() => {
                    setSelectedRequest(request);
                    setReply('');
                    setAmount(
                      String(
                        Math.min(request.amount, balance) /
                          currencyScale(value.currency),
                      ),
                    );
                    setCancelTickets(canCancelTickets);
                    setReason('requested_by_customer');
                    setEditing(true);
                    setError('');
                  }}
                >
                  Review request
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setSelectedRequest(request);
                    setReply('');
                    setDeclining(true);
                    setError('');
                  }}
                >
                  Decline request
                </Button>
              </div>
            )}
        </article>
      ))}
      {declining && selectedRequest && (
        <form
          className="event-product-form"
          onSubmit={(e) => {
            e.preventDefault();
            setDeclineReview({
              action: 'decline_request',
              attendeeRequestId: selectedRequest.id,
              requestRevision: selectedRequest.revision,
              response: reply.trim(),
            });
          }}
        >
          <label htmlFor={replyId + '-decline'}>
            Reply to the buyer
            <Textarea
              id={replyId + '-decline'}
              value={reply}
              required
              minLength={5}
              maxLength={1500}
              disabled={busy}
              onChange={(e) => setReply(e.target.value)}
            />
          </label>
          <p className="event-field-hint">
            The reply appears on their private confirmation. No email is sent.
          </p>
          <div className="event-inline-actions">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setDeclining(false);
                setSelectedRequest(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy || reply.trim().length < 5}>
              Review response
            </Button>
          </div>
        </form>
      )}
      {value.attention && (
        <output className="event-field-hint">{value.attention}</output>
      )}
      {value.refundState === 'failed' && (
        <output className="event-field-hint">
          The last refund failed. Check payment status before reviewing another
          refund.
        </output>
      )}
      <div className="event-inline-actions">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void act({ action: 'refresh' })}
        >
          {busy ? 'Checking…' : 'Check payment'}
        </Button>
        {value.state === 'paid' &&
          balance > 0 &&
          value.refundPending === 0 &&
          !editing &&
          !declining && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setAmount(String(balance / currencyScale(value.currency)));
                setSelectedRequest(null);
                setReply('');
                setCancelTickets(canCancelTickets);
                setEditing(true);
                setError('');
              }}
            >
              Refund payment
            </Button>
          )}
      </div>
      {editing && (
        <form
          className="event-product-form"
          onSubmit={(e) => {
            e.preventDefault();
            const minor = parseMoney(amount, value.currency);
            if (minor === null || minor <= 0 || minor > balance) {
              setError(
                'Enter a refund up to ' +
                  formatMoney(balance, value.currency) +
                  '.',
              );
              return;
            }
            if (cancelTickets && minor !== balance) {
              setError(
                'Refund the full remaining balance to cancel all tickets.',
              );
              return;
            }
            setReview({
              action: 'refund',
              requestId: crypto.randomUUID(),
              revision: value.revision,
              amount: minor,
              cancelTickets,
              reason,
              ...(selectedRequest
                ? {
                    attendeeRequest: {
                      id: selectedRequest.id,
                      revision: selectedRequest.revision,
                      response: reply.trim(),
                    },
                  }
                : {}),
            });
          }}
        >
          <label>
            Refund amount · {value.currency.toUpperCase()}
            <Input
              value={amount}
              inputMode="decimal"
              required
              disabled={busy}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          {selectedRequest && (
            <label htmlFor={replyId + '-refund'}>
              Reply to the buyer (optional)
              <Textarea
                id={replyId + '-refund'}
                value={reply}
                maxLength={1500}
                disabled={busy}
                onChange={(e) => setReply(e.target.value)}
              />
            </label>
          )}
          <label>
            Reason
            <select
              aria-label="Refund reason"
              value={reason}
              disabled={busy}
              onChange={(e) => setReason(e.target.value as Refund['reason'])}
            >
              <option value="requested_by_customer">
                Requested by customer
              </option>
              <option value="duplicate">Duplicate payment</option>
              <option value="fraudulent">Fraudulent payment</option>
            </select>
          </label>
          <label className="event-checkbox-label">
            <input
              type="checkbox"
              disabled={busy || !canCancelTickets}
              checked={cancelTickets}
              onChange={(e) => setCancelTickets(e.target.checked)}
            />
            Cancel every ticket after the refund succeeds
          </label>
          <p className="event-field-hint">
            {cancelTickets
              ? 'Reserved places will be released only after Stripe confirms the refund.'
              : 'Tickets remain valid. Refunds do not undo recorded attendance.'}{' '}
            The refund comes from the organizer’s Stripe balance. Stripe may
            retain processing fees.
          </p>
          <div className="event-inline-actions">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy || value.refundPending > 0}>
              Review refund
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p className="event-product-error" role="alert">
          {error}
        </p>
      )}
      <EventConfirmation
        open={!!review}
        title={
          'Refund ' + formatMoney(review?.amount ?? 0, value.currency) + '?'
        }
        description={`${review?.cancelTickets ? 'Cancel every ticket after the refund succeeds.' : 'Keep every ticket valid.'} This returns money to the original payment method from the organizer’s Stripe account. Pending or unconfirmed refunds reserve the amount until their result is known.${review?.attendeeRequest?.response ? ' Your reply: ' + review.attendeeRequest.response : ''}`}
        action="Confirm refund"
        onClose={() => {
          if (!busy) setReview(null);
        }}
        onConfirm={() => {
          if (review) void act(review);
        }}
      />
      <EventConfirmation
        open={!!declineReview}
        title="Decline this refund request?"
        description={
          'Tickets and payment remain unchanged. The buyer will see this reply on their confirmation: ' +
          (declineReview?.response ?? '')
        }
        action="Confirm response"
        onClose={() => {
          if (!busy) setDeclineReview(null);
        }}
        onConfirm={() => {
          if (declineReview) void act(declineReview);
        }}
      />
    </section>
  );
}
