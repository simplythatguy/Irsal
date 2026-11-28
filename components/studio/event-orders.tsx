'use client';
import { lazy, Suspense, useId, useRef, useState } from 'react';
import { LoadingIndicator } from '@/components/loading-indicator';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { api } from '@/lib/client';
import type { OrderReceipt } from '@/lib/event-orders';
import { useCachedRead } from '@/hooks/use-cached-read';
import { usePageCursors } from '@/hooks/use-page-cursors';
import { useReadCache } from './read-cache';
import { EventEmpty, EventReadState, EventSection } from './event-product-ui';
import { EventConfirmation } from './event-confirmation';
const OrderPaymentControls = lazy(() =>
  import('./order-payment').then((m) => ({ default: m.OrderPaymentControls })),
);
type Summary = {
  id: string;
  eventId: string;
  eventName: string;
  name: string;
  email: string;
  status: OrderReceipt['status'];
  quantity: number;
  checkedIn: number;
  archived: boolean;
  refundRequested: boolean;
  createdAt: string;
};
const statusLabel = (value: string) =>
  ({
    going: 'Confirmed',
    waitlist: 'Waitlist',
    cancelled: 'Cancelled',
    mixed: 'Mixed status',
    pending: 'Payment pending',
  })[value] ?? value;
export function EventOrders({ eventId }: { eventId: string }) {
  const cache = useReadCache();
  const searchId = useId();
  const [scope, setScope] = useState('event'),
    [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [page, setPage] = useState(1),
    [refundRequests, setRefundRequests] = useState('all'),
    [selected, setSelected] = useState<Summary | null>(null);
  const epoch = cache.peekState<number>('event-reports-version') ?? 0;
  const cursors = usePageCursors(scope + '\n' + query + '\n' + refundRequests),
    after = cursors.after(page);
  const url =
    '/api/events/' +
    eventId +
    '/orders?' +
    new URLSearchParams({
      scope,
      search: query,
      page: String(page),
      ...(after ? { after } : {}),
      refundRequests,
      version: String(epoch),
    });
  const read = useCachedRead<{
    orders: Summary[];
    page: number;
    hasMore: boolean;
    nextCursor?: string | null;
  }>(url, true);
  return (
    <>
      <EventSection
        title="Orders"
        action={
          <Button
            variant="ghost"
            disabled={read.busy}
            onClick={() => void read.load(true)}
          >
            Refresh
          </Button>
        }
      >
        <form
          className="event-order-search event-product-form"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
            setPage(1);
          }}
        >
          <label htmlFor={searchId}>
            Search orders
            <Input
              id={searchId}
              value={search}
              maxLength={200}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, email or order ID"
            />
          </label>
          <label>
            Events
            <select
              aria-label="Events"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value);
                setPage(1);
              }}
            >
              <option value="event">This event</option>
              <option value="organization">This organization</option>
              <option value="workspace">All my events</option>
            </select>
          </label>
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
        <label className="event-checkbox-label">
          <input
            type="checkbox"
            checked={refundRequests === 'pending'}
            onChange={(e) => {
              setRefundRequests(e.target.checked ? 'pending' : 'all');
              setPage(1);
            }}
          />
          Refund requests needing a response
        </label>
        <EventReadState
          busy={read.busy}
          error={read.error}
          hasData={!!read.data}
          retry={() => void read.load(true)}
        />
        {read.data &&
          (read.data.orders.length ? (
            <div className="event-order-list">
              {read.data.orders.map((order) => (
                <button
                  type="button"
                  key={order.id}
                  className="event-order-summary"
                  onClick={() => setSelected(order)}
                >
                  <div>
                    <strong>{order.name}</strong>
                    <span>{order.email}</span>
                    {order.refundRequested && <small>Refund request</small>}
                    {scope !== 'event' && <small>{order.eventName}</small>}
                  </div>
                  <div>
                    <strong>
                      {order.quantity}{' '}
                      {order.quantity === 1 ? 'ticket' : 'tickets'}
                    </strong>
                    <span>
                      {statusLabel(order.status)}
                      {order.checkedIn ? ` · ${order.checkedIn} here` : ''}
                    </span>
                    <small>
                      {new Date(order.createdAt).toLocaleDateString()}
                    </small>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <EventEmpty title={query ? 'No matching orders' : 'No orders yet'}>
              {query
                ? 'Try an attendee name, buyer email or a different event scope.'
                : 'New reservations from your public event page appear here. Earlier RSVPs and manual entries stay in the guest list.'}
            </EventEmpty>
          ))}
        <div className="event-guest-pagination">
          <Button
            variant="outline"
            disabled={page === 1 || read.busy}
            onClick={() => setPage((n) => n - 1)}
          >
            Previous
          </Button>
          <span>Page {page}</span>
          <Button
            variant="outline"
            disabled={!read.data?.hasMore || read.busy}
            onClick={() => {
              cursors.remember(page, read.data?.nextCursor);
              setPage((n) => n + 1);
            }}
          >
            Next
          </Button>
        </div>
      </EventSection>
      {selected && (
        <OrderDetails
          key={selected.id}
          summary={selected}
          onClose={() => setSelected(null)}
          onSaved={() => {
            cache.invalidatePrefix('/api/events/');
            void read.load(true);
          }}
        />
      )}
    </>
  );
}
function OrderDetails({
  summary,
  onClose,
  onSaved,
}: {
  summary: Summary;
  onClose: () => void;
  onSaved: () => void;
}) {
  const cache = useReadCache(),
    url =
      '/api/events/' +
      summary.eventId +
      '/orders/' +
      summary.id +
      '?version=' +
      (cache.peekState<number>('event-reports-version') ?? 0);
  const read = useCachedRead<OrderReceipt>(url, true);
  const [review, setReview] = useState<{
      status: 'going' | 'cancelled';
      revision: number;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  async function save(value: NonNullable<typeof review>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api<OrderReceipt>(url, {
        method: 'PUT',
        body: JSON.stringify(value),
      });
      cache.remember(url, result);
      cache.rememberState(
        'event-reports-version',
        (cache.peekState<number>('event-reports-version') ?? 0) + 1,
      );
      onSaved();
      await read.load(true);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const order = read.data;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="event-product-dialog event-order-dialog">
        <DialogHeader>
          <DialogTitle>{order?.name ?? summary.name}</DialogTitle>
          <DialogDescription>
            {summary.eventName} · Order {summary.id.slice(0, 8)}
          </DialogDescription>
        </DialogHeader>
        <EventReadState
          busy={read.busy}
          error={read.error}
          hasData={!!order}
          retry={() => void read.load(true)}
        />
        {order && (
          <>
            <p className="event-field-hint">
              {order.email} · {statusLabel(order.status)}
            </p>
            {order.payment && (
              <Suspense fallback={<LoadingIndicator label="Opening payment" />}>
                <OrderPaymentControls
                  value={order.payment}
                  eventId={summary.eventId}
                  orderId={summary.id}
                  canCancelTickets={
                    !summary.archived &&
                    order.items.every((item) =>
                      item.admissions.every((a) => !a.checkedInAt),
                    )
                  }
                  onChanged={async () => {
                    cache.invalidatePrefix('/api/events/');
                    await read.load(true);
                    onSaved();
                  }}
                />
              </Suspense>
            )}
            {order.items.map((item) => (
              <div className="event-order-item" key={item.id}>
                <h3>
                  {item.quantity} × {item.ticketName}{' '}
                  <span>{statusLabel(item.status)}</span>
                </h3>
                {item.answers.map((answer) => (
                  <p key={answer.id}>
                    {answer.label}:{' '}
                    {Array.isArray(answer.value)
                      ? answer.value.join(', ')
                      : answer.value === true
                        ? 'Agreed'
                        : String(answer.value)}
                  </p>
                ))}
                {item.admissions.map((a) => (
                  <div className="event-admission-row" key={a.id}>
                    <div>
                      <strong>{a.name}</strong>
                      {a.email && <small>{a.email}</small>}
                      {a.answers.map((answer) => (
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
                    <small>
                      {a.checkedInAt ? 'Checked in' : 'Not checked in'}
                    </small>
                  </div>
                ))}
              </div>
            ))}
            {error && (
              <p className="event-product-error" role="alert">
                {error}
              </p>
            )}
            <div className="event-dialog-actions">
              <Button
                variant="outline"
                disabled={busy || read.busy}
                onClick={() => void read.load(true)}
              >
                Refresh order
              </Button>
              {!summary.archived && order.status === 'waitlist' && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    setReview({ status: 'going', revision: order.revision })
                  }
                >
                  Confirm all tickets
                </Button>
              )}
              {!summary.archived && order.canCancel && (
                <Button
                  variant="ghost"
                  className="event-danger-text"
                  disabled={busy}
                  onClick={() =>
                    setReview({ status: 'cancelled', revision: order.revision })
                  }
                >
                  Cancel order
                </Button>
              )}
            </div>
            <EventConfirmation
              open={!!review}
              title={
                review?.status === 'going'
                  ? 'Confirm this waitlisted order?'
                  : 'Cancel every ticket in this order?'
              }
              description={`${order.items.reduce((n, i) => n + i.quantity, 0)} tickets for ${order.name}. ${review?.status === 'going' ? 'Every ticket must have space. All are confirmed together, or none are changed.' : 'All reserved places will be released.'} No email is sent.`}
              action={
                review?.status === 'going'
                  ? 'Confirm all tickets'
                  : 'Cancel all tickets'
              }
              destructive={review?.status !== 'going'}
              onClose={() => setReview(null)}
              onConfirm={() => {
                if (review) void save(review);
              }}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
