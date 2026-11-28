'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useCachedRead } from '@/hooks/use-cached-read';
import { usePageCursors } from '@/hooks/use-page-cursors';
import { useReadCache } from './read-cache';
import {
  DEFAULT_FINANCE_FILTERS,
  type FinanceFilters,
  type FinanceReport,
} from '@/lib/event-finance';
import { formatMoney } from '@/lib/event-money';
import { Button } from '@/components/ui/button';
import {
  EventEmpty,
  EventReadState,
  EventSection,
  downloadEventFile,
} from './event-product-ui';
import { DateField } from './date-field';
import { viewerZone, zoneSuffix } from '@/lib/moment-label';

export function EventFinance({ eventId }: { eventId: string }) {
  const cache = useReadCache(),
    id = useId(),
    key = 'event-finance-filters:' + eventId;
  const [filters, setFilters] = useState<FinanceFilters>(
      () => cache.peekState<FinanceFilters>(key) ?? DEFAULT_FINANCE_FILTERS,
    ),
    [page, setPage] = useState(1),
    [exporting, setExporting] = useState(false),
    [error, setError] = useState('');
  const exportLock = useRef(false);
  const exportRequest = useRef<AbortController | null>(null);
  useEffect(() => () => exportRequest.current?.abort(), []);
  const cursors = usePageCursors(JSON.stringify(filters)),
    after = cursors.after(page);
  const url =
    '/api/events/' +
    eventId +
    '/finance?' +
    new URLSearchParams({
      ...filters,
      page: String(page),
      ...(after ? { after } : {}),
      version: String(cache.peekState<number>('event-reports-version') ?? 0),
    });
  const read = useCachedRead<FinanceReport>(url);
  const inZone = zoneSuffix(read.data?.timeZone ?? viewerZone());
  function filter(patch: Partial<FinanceFilters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    setPage(1);
    cache.rememberState(key, next);
    setError('');
    exportRequest.current?.abort();
  }
  async function exportCsv() {
    if (exportLock.current) return;
    exportLock.current = true;
    setExporting(true);
    setError('');
    const controller = new AbortController();
    exportRequest.current = controller;
    try {
      const response = await fetch(url + '&format=csv', {
        signal: controller.signal,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw Error(
          result && typeof result === 'object' && 'error' in result
            ? String(result.error)
            : 'The report could not be exported.',
        );
      }
      downloadEventFile(
        await response.text(),
        'ticket-payments-' + filters.mode + '.csv',
        'text/csv;charset=utf-8',
      );
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    } finally {
      exportLock.current = false;
      setExporting(false);
    }
  }
  return (
    <EventSection
      title="Ticket payments"
      className="event-finance-report"
      action={
        <div className="event-inline-actions">
          <Button
            variant="ghost"
            disabled={read.busy}
            onClick={() => void read.load(true)}
          >
            Refresh
          </Button>
          <Button
            variant="outline"
            disabled={!read.data?.total || exporting}
            onClick={() => void exportCsv()}
          >
            {exporting ? 'Exporting…' : 'Export CSV'}
          </Button>
        </div>
      }
    >
      <div className="event-report-filters event-finance-filters event-product-form">
        <label htmlFor={id + '-scope'}>
          Report scope
          <select
            id={id + '-scope'}
            aria-label="Report scope"
            value={filters.scope}
            onChange={(e) =>
              filter({ scope: e.target.value as FinanceFilters['scope'] })
            }
          >
            <option value="event">This event</option>
            <option value="organization">This organization</option>
            <option value="workspace">All my events</option>
          </select>
        </label>
        <label htmlFor={id + '-mode'}>
          Payments
          <select
            id={id + '-mode'}
            aria-label="Payments"
            value={filters.mode}
            onChange={(e) =>
              filter({ mode: e.target.value as FinanceFilters['mode'] })
            }
          >
            <option value="live">Live payments</option>
            <option value="test">Test payments</option>
          </select>
        </label>
        <label htmlFor={id + '-from'}>
          {'Orders from' + inZone}
          <DateField
            mode="date"
            label={'Orders from' + inZone}
                    optional
            id={id + '-from'}
            value={filters.from}
            onValueChange={(value) => filter({ from: value })}
          />
        </label>
        <label htmlFor={id + '-to'}>
          {'Orders through' + inZone}
          <DateField
            mode="date"
            label={'Orders through' + inZone}
                    optional
            id={id + '-to'}
            value={filters.to}
            onValueChange={(value) => filter({ to: value })}
          />
        </label>
      </div>
      <p className="event-field-hint">
        Saved payment records for orders placed in this period, including their
        later refunds. Processing fees, taxes, disputes and bank payouts are not
        included. Check an order’s payment to reconcile its latest Stripe state.
      </p>
      {filters.mode === 'test' && (
        <output className="event-field-hint">
          Test payments only. These figures do not represent real money.
        </output>
      )}
      <EventReadState
        busy={read.busy}
        error={read.error}
        hasData={!!read.data}
        retry={() => void read.load(true)}
      />
      {error && (
        <p className="event-product-error" role="alert">
          {error}
        </p>
      )}
      {read.data?.summary.map((s) => (
        <section
          className="event-finance-summary"
          key={s.currency}
          aria-label={s.currency.toUpperCase() + ' payment totals'}
        >
          <h3>{s.currency.toUpperCase()}</h3>
          <dl>
            <div>
              <dt>Collected</dt>
              <dd>{formatMoney(s.collected, s.currency)}</dd>
              <small>
                {s.paidOrders} paid {s.paidOrders === 1 ? 'order' : 'orders'}
              </small>
            </div>
            <div>
              <dt>Refunded</dt>
              <dd>{formatMoney(s.refunded, s.currency)}</dd>
            </div>
            <div>
              <dt>After refunds, before fees</dt>
              <dd>{formatMoney(s.collected - s.refunded, s.currency)}</dd>
            </div>
            <div>
              <dt>Refund pending</dt>
              <dd>{formatMoney(s.pendingRefund, s.currency)}</dd>
            </div>
          </dl>
          {s.awaitingPayment > 0 && (
            <p className="event-field-hint">
              {s.awaitingPayment} awaiting payment ·{' '}
              {formatMoney(s.awaitingAmount, s.currency)} not collected
            </p>
          )}
        </section>
      ))}
      {read.data?.total === 0 && (
        <EventEmpty title={'No ' + filters.mode + ' ticket payments'}>
          Try another event scope or date range. Free orders appear in the
          attendance report.
        </EventEmpty>
      )}
      {!!read.data?.rows.length && (
        /* oxlint-disable jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to focus and scroll the overflowing data table. */
        <section
          className="event-finance-table"
          tabIndex={0}
          aria-label="Payment records"
        >
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Status</th>
                <th>Collected</th>
                <th>Refunded</th>
                <th>Refund pending</th>
              </tr>
            </thead>
            <tbody>
              {read.data.rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.buyer ?? 'Order removed'}</strong>
                    <small>{r.eventName}</small>
                    <small>
                      {r.orderId?.slice(0, 8) ?? r.id.slice(0, 8)} ·{' '}
                      {new Date(r.createdAt).toLocaleDateString()}
                    </small>
                  </td>
                  <td>
                    {r.state === 'paid'
                      ? r.refunded === r.amount
                        ? 'Refunded'
                        : r.refunded > 0
                          ? 'Partially refunded'
                          : 'Paid'
                      : r.state === 'open'
                        ? 'Awaiting payment'
                        : r.state === 'expired'
                          ? 'Expired'
                          : r.state === 'failed'
                            ? 'Failed'
                            : 'Pending'}
                    {r.attention && <small>{r.attention}</small>}
                  </td>
                  <td>
                    {formatMoney(r.state === 'paid' ? r.amount : 0, r.currency)}
                  </td>
                  <td>{formatMoney(r.refunded, r.currency)}</td>
                  <td>{formatMoney(r.pendingRefund, r.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        /* oxlint-enable jsx-a11y/no-noninteractive-tabindex */
      )}
      <div className="event-guest-pagination">
        <Button
          variant="outline"
          disabled={page === 1 || read.busy}
          onClick={() => setPage((v) => v - 1)}
        >
          Previous
        </Button>
        <span>Page {page}</span>
        <Button
          variant="outline"
          disabled={!read.data?.hasMore || read.busy}
          onClick={() => {
            cursors.remember(page, read.data?.nextCursor);
            setPage((v) => v + 1);
          }}
        >
          Next
        </Button>
      </div>
    </EventSection>
  );
}
