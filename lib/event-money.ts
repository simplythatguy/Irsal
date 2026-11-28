import type { OrderPrice } from './event-discounts';
import { z } from 'zod';

export const TICKET_CURRENCIES = [
  'cad',
  'usd',
  'eur',
  'gbp',
  'aud',
  'nzd',
  'jpy',
] as const;
export const ticketCurrencySchema = z.enum(TICKET_CURRENCIES);
export type TicketCurrency = z.infer<typeof ticketCurrencySchema>;
export const refundPolicySchema = z.enum([
  'contact_host',
  'no_refunds',
  '1_day',
  '7_days',
  '30_days',
]);
export const REFUND_POLICIES = {
  contact_host: 'Contact the organizer to request a refund',
  no_refunds: 'No refunds, except where required by law',
  '1_day': 'Refund requests up to 1 day before the event',
  '7_days': 'Refund requests up to 7 days before the event',
  '30_days': 'Refund requests up to 30 days before the event',
} as const;
export function currencyScale(currency: string) {
  return currency === 'jpy' ? 1 : 100;
}
export function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency: currency.toUpperCase(),
    currencyDisplay: 'code',
  }).format(amount / currencyScale(currency));
}
export function parseMoney(value: string, currency: string): number | null {
  const scale = currencyScale(currency),
    trimmed = value.trim();
  if (!(scale === 1 ? /^\d{1,8}$/ : /^\d{1,6}(?:\.\d{1,2})?$/).test(trimmed))
    return null;
  const [whole, fraction = ''] = trimmed.split('.');
  const amount =
    Number(whole) * scale + (scale === 1 ? 0 : Number(fraction.padEnd(2, '0')));
  return Number.isSafeInteger(amount) && amount <= 99999999 ? amount : null;
}
export const refundRequestInputSchema = z.object({
  requestId: z.uuid(),
  revision: z.number().int().positive(),
  amount: z.number().int().positive().max(999999999),
  reason: z.string().trim().min(5).max(1500),
});
export type RefundRequestInput = z.infer<typeof refundRequestInputSchema>;
export type OrderPayment = {
  pricing?: OrderPrice;
  id: string;
  revision: number;
  state: 'creating' | 'open' | 'processing' | 'paid' | 'expired' | 'failed';
  mode: 'test' | 'live';
  amount: number;
  items: { name: string; quantity: number; price: number }[];
  currency: TicketCurrency;
  refunded: number;
  refundPending: number;
  fulfilled: boolean;
  checkoutUrl: string | null;
  expiresAt: string;
  refundPolicy: keyof typeof REFUND_POLICIES;
  refundState: 'none' | 'pending' | 'succeeded' | 'failed' | 'unknown';
  attention: string;
  requests: RefundRequest[];
};
export type RefundRequest = {
  id: string;
  revision: number;
  amount: number;
  reason: string;
  policy: keyof typeof REFUND_POLICIES;
  policyDeadline: string | null;
  withinPolicy: boolean | null;
  state: 'requested' | 'declined' | 'submitted';
  response: string;
  refundState: 'pending' | 'unknown' | 'succeeded' | 'failed' | null;
  refundAmount: number | null;
  createdAt: string;
};
export function refundRequestLabel(request: RefundRequest) {
  if (request.state === 'declined') return 'Request declined';
  if (request.state === 'requested') return 'Waiting for the organizer';
  return request.refundState === 'succeeded'
    ? 'Refund issued'
    : request.refundState === 'failed'
      ? 'Refund failed'
      : 'Refund in progress';
}
