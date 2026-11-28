import { csvCell } from './event-operations.ts';
import { currencyScale } from './event-money.ts';

export type FinanceFilters = {
  scope: 'event' | 'organization' | 'workspace';
  mode: 'live' | 'test';
  from: string;
  to: string;
};
export const DEFAULT_FINANCE_FILTERS: FinanceFilters = {
  scope: 'event',
  mode: 'live',
  from: '',
  to: '',
};
export type FinanceSummary = {
  currency: string;
  orders: number;
  paidOrders: number;
  collected: number;
  refunded: number;
  pendingRefund: number;
  awaitingPayment: number;
  awaitingAmount: number;
};
export type FinanceRow = {
  id: string;
  eventId: string;
  eventName: string;
  orderId: string | null;
  buyer: string | null;
  createdAt: string;
  checkedAt: string | null;
  currency: string;
  mode: 'test' | 'live';
  state: string;
  amount: number;
  refunded: number;
  pendingRefund: number;
  attention: string;
};
export type FinanceReport = {
  summary: FinanceSummary[];
  rows: FinanceRow[];
  page: number;
  hasMore: boolean;
  nextCursor?: string | null;
  total: number;
  /** The zone whose calendar days the date filters use: the event's own. */
  timeZone?: string;
  generatedAt: string;
};
export function financeCsv(report: FinanceReport) {
  const decimal = (amount: number, currency: string) =>
    (amount / currencyScale(currency)).toFixed(currency === 'jpy' ? 0 : 2);
  return (
    '\uFEFF' +
    [
      [
        'Order ID',
        'Event',
        'Buyer',
        'Order placed (UTC)',
        'Mode',
        'Currency',
        'Payment status',
        'Order amount',
        'Confirmed collected',
        'Confirmed refunded',
        'Refund pending',
        'Collected less refunds before fees',
        'Last payment check (UTC)',
        'Attention',
      ],
      ...report.rows.map((r) => [
        r.orderId ?? 'Order removed',
        r.eventName,
        r.buyer ?? '',
        r.createdAt,
        r.mode,
        r.currency.toUpperCase(),
        r.state,
        decimal(r.amount, r.currency),
        decimal(r.state === 'paid' ? r.amount : 0, r.currency),
        decimal(r.refunded, r.currency),
        decimal(r.pendingRefund, r.currency),
        decimal((r.state === 'paid' ? r.amount : 0) - r.refunded, r.currency),
        r.checkedAt ?? '',
        r.attention,
      ]),
    ]
      .map((r) => r.map(csvCell).join(','))
      .join('\r\n')
  );
}
