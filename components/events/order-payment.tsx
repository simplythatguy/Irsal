'use client';
import {
  formatMoney,
  REFUND_POLICIES,
  type OrderPayment,
  type RefundRequestInput,
} from '@/lib/event-money';
import { AttendeeRefundRequest } from './refund-request';
import { OrderPriceSummary } from './order-price';

export function OrderPaymentStatus({
  payment,
  busy,
  contactEmail,
  onRefresh,
  onRestart,
  separateWindow,
  onRequest,
}: {
  payment: OrderPayment;
  busy: boolean;
  contactEmail: string;
  onRefresh: () => void;
  onRestart: () => void;
  separateWindow: boolean;
  onRequest: (value: RefundRequestInput) => Promise<void>;
}) {
  const finished = ['expired', 'failed'].includes(payment.state);
  return (
    <section className="public-order-payment" aria-label="Payment details">
      {!payment.fulfilled && (
        <div className="public-order-lines">
          {payment.items.map((item, index) => (
            <div key={index}>
              <span>
                {item.quantity} × {item.name}
              </span>
              <strong>
                {item.price
                  ? formatMoney(item.price * item.quantity, payment.currency)
                  : 'Free'}
              </strong>
            </div>
          ))}
        </div>
      )}
      {payment.pricing ? (
        <OrderPriceSummary
          price={payment.pricing}
          totalLabel={payment.state === 'paid' ? 'Paid' : 'Order total'}
        />
      ) : (
        <div className="public-order-total">
          <span>{payment.state === 'paid' ? 'Paid' : 'Order total'}</span>
          <strong>{formatMoney(payment.amount, payment.currency)}</strong>
        </div>
      )}
      {payment.mode === 'test' && (
        <p className="public-event-disclosure">
          Test checkout · No real money is collected.
        </p>
      )}
      {payment.refunded > 0 && (
        <p>Refunded: {formatMoney(payment.refunded, payment.currency)}</p>
      )}
      {payment.refundPending > 0 && (
        <output>
          Refund pending: {formatMoney(payment.refundPending, payment.currency)}
          . It is not confirmed yet.
        </output>
      )}
      {payment.state !== 'paid' && !finished && (
        <>
          <p>
            {payment.state === 'open'
              ? 'Your places are reserved while you complete payment. Tickets appear after payment is verified.'
              : 'Payment is being checked. Keep this confirmation and check its status before making another payment.'}
          </p>
          <p className="public-payment-deadline">
            Reservation deadline{' '}
            <time dateTime={payment.expiresAt}>
              {new Intl.DateTimeFormat('en-CA', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: 'UTC',
              }).format(new Date(payment.expiresAt))}{' '}
              UTC
            </time>
          </p>
          <p className="public-event-disclosure">
            Check payment status for the latest reservation status.
          </p>
        </>
      )}
      {payment.attention && <output>{payment.attention}</output>}
      {payment.checkoutUrl && !busy && (
        <a
          className="public-event-primary"
          href={payment.checkoutUrl}
          target={separateWindow ? '_blank' : undefined}
          rel="noopener noreferrer"
        >
          Continue to Stripe
        </a>
      )}
      {separateWindow && payment.checkoutUrl && (
        <p className="public-event-disclosure">
          Keep this confirmation open while paying in the new tab.
        </p>
      )}
      {!finished && (
        <button
          type="button"
          className="public-event-secondary"
          disabled={busy}
          onClick={onRefresh}
        >
          {busy ? 'Checking payment…' : 'Check payment status'}
        </button>
      )}
      {finished && (
        <>
          <p>
            {payment.state === 'expired'
              ? 'This checkout expired and its places were released.'
              : 'This checkout could not be created. No payment was collected.'}
          </p>
          <button
            type="button"
            className="public-event-secondary"
            disabled={busy}
            onClick={onRestart}
          >
            Choose tickets again
          </button>
        </>
      )}
      <p className="public-event-disclosure">
        {REFUND_POLICIES[payment.refundPolicy]}.{' '}
        {contactEmail && (
          <a href={'mailto:' + contactEmail}>Contact the organizer</a>
        )}
      </p>
      <AttendeeRefundRequest
        payment={payment}
        busy={busy}
        onRequest={onRequest}
      />
    </section>
  );
}
