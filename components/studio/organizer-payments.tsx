'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCachedRead } from '@/hooks/use-cached-read';
import { api } from '@/lib/client';
import type { OrganizerPayments } from '@/lib/organizer-payments';
import { useReadCache } from './read-cache';
import { EventReadState } from './event-product-ui';

export function OrganizerPaymentsEditor({
  organizationId,
}: {
  organizationId: string;
}) {
  const url =
    '/api/organizers/' + encodeURIComponent(organizationId) + '/payments';
  const cache = useReadCache();
  const read = useCachedRead<OrganizerPayments>(url);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [continueUrl, setContinueUrl] = useState('');
  const locked = useRef(false);
  const current = read.data;
  const load = read.load;
  useEffect(() => {
    const refresh = () => {
      void load(true);
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [load]);
  async function act(action: 'connect' | 'refresh') {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setContinueUrl('');
    // Open only from the native click. A blocked popup becomes an explicit link.
    const popup =
      action === 'connect'
        ? window.open('about:blank', '_blank', 'popup,width=720,height=800')
        : null;
    if (popup) popup.opener = null;
    try {
      if (action === 'connect') {
        const result = await api<{ url: string }>(url, {
          method: 'POST',
          body: JSON.stringify({ action }),
        });
        const destination = new URL(result.url);
        if (
          destination.origin !== 'https://connect.stripe.com' ||
          destination.pathname !== '/oauth/authorize'
        )
          throw new Error('The connection link is invalid. Try again.');
        if (popup && !popup.closed) popup.location.href = result.url;
        else setContinueUrl(result.url);
      } else {
        const result = await api<OrganizerPayments>(url, {
          method: 'POST',
          body: JSON.stringify({ action }),
        });
        cache.remember(url, result);
        await read.load();
      }
    } catch (cause) {
      popup?.close();
      setError((cause as Error).message);
      // A revoked connection can have changed the saved status on a failed refresh.
      await read.load(true);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="event-management-form organizer-payments">
      <EventReadState
        busy={read.busy}
        error={read.error}
        hasData={!!current}
        retry={() => void read.load(true)}
      />
      {current && (
        <>
          <div className="organizer-payment-heading">
            <h2>Organizer payments</h2>
            <span className="event-status-label">
              {current.mode === 'test' ? 'Test mode' : 'Live mode'}
            </span>
          </div>
          <p className="event-management-note">
            Ticket payments go to your organization’s own Stripe account. Manage
            banking and payouts in Stripe.
          </p>
          {!current.configured && (
            <output className="event-management-note">
              Payment setup is not available yet. Irsal’s Stripe configuration
              needs to be completed.
            </output>
          )}
          <dl className="organizer-payment-status">
            <div>
              <dt>Connection</dt>
              <dd>
                {current.state === 'unavailable'
                  ? 'Needs reconnection'
                  : current.accountId
                    ? current.label || 'Stripe account'
                    : 'Not connected'}
              </dd>
            </div>
            {current.accountId && (
              <>
                <div>
                  <dt>Payments</dt>
                  <dd>
                    {current.chargesEnabled
                      ? 'Enabled in Stripe'
                      : 'Not enabled in Stripe'}
                  </dd>
                </div>
                <div>
                  <dt>Payouts</dt>
                  <dd>
                    {current.payoutsEnabled
                      ? 'Enabled in Stripe'
                      : 'Not enabled in Stripe'}
                  </dd>
                </div>
                {current.checkedAt && (
                  <div>
                    <dt>Last verified</dt>
                    <dd>{new Date(current.checkedAt).toLocaleString()}</dd>
                  </div>
                )}
              </>
            )}
          </dl>
          <p className="event-management-note">
            {current.checkoutEnabled
              ? 'Paid checkout is available. Set ticket prices in Guests → Tickets. Payments and Stripe processing fees belong to this account.'
              : 'Paid checkout is not enabled for this organization yet. Connecting an account does not start collecting payments.'}
          </p>
          <div className="event-management-actions">
            {(!current.accountId || current.state === 'unavailable') && (
              <Button
                disabled={busy || !current.configured}
                onClick={() => void act('connect')}
              >
                {current.accountId ? 'Reconnect Stripe' : 'Connect Stripe'}
                <ArrowUpRight size={16} />
              </Button>
            )}
            {current.configured && (
              <Button
                variant="ghost"
                disabled={busy || !current.configured}
                onClick={() =>
                  current.accountId ? void act('refresh') : void read.load(true)
                }
              >
                <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
                {current.accountId ? 'Refresh status' : 'Check connection'}
              </Button>
            )}
            {current.accountId && (
              <Button
                variant="outline"
                render={
                  <a
                    href="https://dashboard.stripe.com/"
                    aria-label="Open Stripe"
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                Open Stripe
                <ArrowUpRight size={16} />
              </Button>
            )}
            {continueUrl && (
              <Button
                render={
                  <a
                    href={continueUrl}
                    aria-label="Continue to Stripe"
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                Continue to Stripe
                <ArrowUpRight size={16} />
              </Button>
            )}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="event-management-error">
          {error}
        </p>
      )}
    </section>
  );
}
