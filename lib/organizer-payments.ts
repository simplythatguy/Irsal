export type OrganizerPayments = {
  organizationId: string;
  configured: boolean;
  checkoutEnabled: boolean;
  mode: 'test' | 'live';
  revision: number;
  accountId: string | null;
  label: string;
  state: 'unconnected' | 'connected' | 'unavailable';
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  country: string;
  currency: string;
  checkedAt: string | null;
};
