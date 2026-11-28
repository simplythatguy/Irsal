'use client';
import { ChevronRight, CircleHelp, TriangleAlert, Unplug, X } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { SocialAccount, SocialDelivery } from '@/lib/social-contract';
import { deliveryLabel, PLATFORM_NAMES } from '@/lib/social-platforms';
import { needsDeliveryAttention } from '@/lib/studio-overview';
import { api } from '@/lib/client';
import { toast } from '@/lib/notifications';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { LoadingIndicator } from '@/components/loading-indicator';
import { SocialPlatformIcon } from './social-platform-icon';
import { useReadCache } from './read-cache';
import { useOverviewRead, type DeliveryPage } from './use-overview';
import type { SocialAccountsResponse } from '@/lib/social-contract';
import { momentLabel } from '@/lib/moment-label';

const emptyDismissedNotices: string[] = [];
const dismissedNoticesKey = 'overview-dismissed-notifications';
const ATTENTION_READ = '/api/publish?filter=attention&limit=20';
/** The platform's name inside a sentence: X, not X (Twitter). */
const named = (platform: SocialAccount['platform']) => (platform === 'x' ? 'X' : PLATFORM_NAMES[platform]);
/** The account's own name, or nothing when it only repeats the platform ("Sandbox X"). */
const ownName = (account: SocialAccount) =>
  [named(account.platform), 'sandbox ' + named(account.platform)].some(
    (generic) => generic.toLowerCase() === account.name.trim().toLowerCase(),
  )
    ? ''
    : account.name;

function ReadState({
  error,
  busy,
  hasData,
  retry,
}: {
  error: string;
  busy: boolean;
  hasData: boolean;
  retry: () => void;
}) {
  return error ? (
    <div className="overview-error" role="alert">
      <span>
        {hasData
          ? 'Couldn’t refresh. Showing the last result.'
          : 'Couldn’t load this section.'}
      </span>
      <Button variant="ghost" size="sm" onClick={retry} disabled={busy}>
        Try again
      </Button>
    </div>
  ) : !hasData && busy ? (
    <LoadingIndicator label="Loading this section" />
  ) : null;
}

function AttentionRow({
  account,
  title,
  subtitle,
  dismissName = title,
  href,
  detail,
  status,
  connection = false,
  unconfirmed = false,
  sandbox = false,
  onDismiss,
  dismissing = false,
}: {
  account: SocialAccount;
  title: string;
  /** The second line; defaults to the account name. */
  subtitle?: string;
  dismissName?: string;
  href: string;
  detail: string;
  status: string;
  connection?: boolean;
  unconfirmed?: boolean;
  sandbox?: boolean;
  onDismiss: () => void;
  dismissing?: boolean;
}) {
  const descriptionId = useId();
  const StatusIcon = connection
    ? Unplug
    : unconfirmed
      ? CircleHelp
      : TriangleAlert;
  const identity = `${account.name} · ${PLATFORM_NAMES[account.platform]}`;
  const label = `${title} · ${connection ? PLATFORM_NAMES[account.platform] : identity} · ${status}${sandbox ? ' · Sandbox' : ''}`;
  return (
    <div className="overview-attention-item">
      <Tooltip>
        <TooltipTrigger
          render={
            <a
              href={href}
              aria-label={label}
              aria-describedby={descriptionId}
            />
          }
          className="overview-row overview-attention-row"
        >
          <span className="overview-platform-mark" aria-hidden="true">
            <SocialPlatformIcon platform={account.platform} />
          </span>
          <span className="overview-row-copy">
            <strong>{title}</strong>
            {(subtitle || !connection || sandbox) && (
              <span className="overview-row-detail">
                {[subtitle ?? (connection ? '' : account.name), sandbox ? 'Sandbox' : ''].filter(Boolean).join(' · ')}
              </span>
            )}
          </span>
          <StatusIcon
            className="overview-attention-symbol"
            size={17}
            aria-hidden="true"
          />
          <span className="overview-attention-action" aria-hidden="true">
            {connection ? 'Reconnect' : 'Review'}
          </span>
        </TooltipTrigger>
        <span id={descriptionId} className="sr-only">
          {identity}. {status}. {detail}
        </span>
        <TooltipContent
          role="tooltip"
          className="overview-attention-tooltip"
          side="top"
          align="start"
        >
          <strong>{identity}</strong>
          <span>{status}</span>
          <span>{detail}</span>
        </TooltipContent>
      </Tooltip>
      <Button
        variant="ghost"
        size="icon"
        aria-label={'Dismiss notification for ' + dismissName}
        title="Dismiss notification"
        disabled={dismissing}
        onClick={onDismiss}
      >
        <X size={16} aria-hidden="true" />
      </Button>
    </div>
  );
}
function DeliveryRow({
  delivery: d,
  attention = false,
  onDismiss,
}: {
  delivery: SocialDelivery;
  attention?: boolean;
  onDismiss?: () => void;
}) {
  const cache = useReadCache();
  const [dismissing, setDismissing] = useState(false);
  const dismissLock = useRef(false);
  async function dismiss() {
    if (dismissLock.current) return;
    dismissLock.current = true;
    setDismissing(true);
    try {
      await api('/api/publish/' + d.id, {
        method: 'POST',
        body: JSON.stringify({
          action: 'dismiss',
          requestId: crypto.randomUUID(),
        }),
      });
    } catch (error) {
      if (
        !(error instanceof Error && 'status' in error && error.status === 404)
      ) {
        toast.error(
          error instanceof Error
            ? error.message
            : 'Could not dismiss notification.',
        );
        return;
      }
    } finally {
      dismissLock.current = false;
      setDismissing(false);
    }
    cache.invalidate('/api/publish/' + d.id);
    cache.invalidatePrefix('/api/publish?');
    cache.invalidatePrefix('activity:');
    onDismiss?.();
  }
  const href =
    '#inbox?' +
    new URLSearchParams({
      view: 'activity',
      filter: attention ? 'attention' : 'scheduled',
      post: d.id,
    });
  if (attention)
    return (
      <AttentionRow
        account={d.account}
        title={
          d.status === 'failed'
            ? `Couldn’t post to ${named(d.account.platform)}`
            : d.status === 'unconfirmed'
              ? `Checking delivery on ${named(d.account.platform)}`
              : `Check the post on ${named(d.account.platform)}`
        }
        subtitle={[d.designName, ownName(d.account)].filter(Boolean).join(' · ')}
        dismissName={d.designName}
        href={href}
        detail={
          d.error || 'Open this post to review its latest delivery status.'
        }
        status={deliveryLabel(d)}
        unconfirmed={d.status === 'unconfirmed'}
        sandbox={d.sandbox}
        onDismiss={() => void dismiss()}
        dismissing={dismissing}
      />
    );
  return (
    <a className="overview-row" href={href}>
      <span className="overview-platform-mark">
        <SocialPlatformIcon platform={d.account.platform} />
        <span className="sr-only">{PLATFORM_NAMES[d.account.platform]}</span>
      </span>
      <span className="overview-row-copy">
        <strong>{d.designName}</strong>
        <small>
          {d.account.name}
          {d.sandbox ? ' · Sandbox' : ''}
        </small>
      </span>
      <span className="overview-row-meta">
        {!(d.status === 'scheduled' && d.scheduledAt) &&
          deliveryLabel(d)}
        {d.scheduledAt && (
          <time dateTime={d.scheduledAt}>
            {momentLabel(d.scheduledAt)}
          </time>
        )}
      </span>
      <ChevronRight size={15} aria-hidden="true" />
    </a>
  );
}
function useDismissedNotices() {
  const cache = useReadCache();
  const dismissed = useSyncExternalStore(
    useCallback(
      (changed) => cache.observeState(dismissedNoticesKey, changed),
      [cache],
    ),
    () =>
      cache.peekState<string[]>(dismissedNoticesKey) ?? emptyDismissedNotices,
    () => emptyDismissedNotices,
  );
  const dismiss = (key: string) => {
    const previous =
      cache.peekState<string[]>(dismissedNoticesKey) ?? emptyDismissedNotices;
    cache.rememberState(
      dismissedNoticesKey,
      [...previous.filter((value) => value !== key), key].slice(-200),
    );
  };
  return { dismissed, dismiss };
}

/** Failed or unconfirmed posts per event, for orange trailing text on Home rows. */
export function useEventProblems() {
  const attention = useOverviewRead<DeliveryPage>(ATTENTION_READ);
  const { dismissed } = useDismissedNotices();
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const delivery of attention.data?.deliveries ?? [])
      if (delivery.designId && needsDeliveryAttention(delivery) && !dismissed.includes(delivery.id))
        counts.set(delivery.designId, (counts.get(delivery.designId) ?? 0) + 1);
    return counts;
  }, [attention.data, dismissed]);
}

const connectionNoticeKey = (account: SocialAccount) =>
  JSON.stringify([account.id, account.status, account.unavailable, account.expiresAt]);

/** Inbox > Activity: connection alerts and failed posts, each with its own dismiss action. */
export function InboxAttention() {
  const attention = useOverviewRead<DeliveryPage>(ATTENTION_READ);
  const connections = useOverviewRead<SocialAccountsResponse>('/api/accounts');
  const { dismissed, dismiss } = useDismissedNotices();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
  const unhealthy =
    connections.data?.accounts.filter(
      (a) =>
        !dismissed.includes(connectionNoticeKey(a)) &&
        (a.status !== 'active' ||
          a.unavailable ||
          (!!a.expiresAt && Date.parse(a.expiresAt) <= now)),
    ) ?? [];
  const failures = (attention.data?.deliveries ?? []).filter(
    (delivery) =>
      needsDeliveryAttention(delivery) && !dismissed.includes(delivery.id),
  );
  const loaded = !!attention.data && !!connections.data;
  if (loaded && !attention.error && !connections.error && !failures.length && !unhealthy.length)
    return null;
  return (
    <section className="overview-attention" aria-labelledby="inbox-attention-title">
      <h2 id="inbox-attention-title" className="ibx-day-label">Needs attention</h2>
      <ReadState {...attention} hasData={!!attention.data} retry={attention.refresh} />
      <ReadState {...connections} hasData={!!connections.data} retry={connections.refresh} />
      {unhealthy.map((a) => (
        <AttentionRow
          key={a.id}
          account={a}
          title={`Reconnect ${named(a.platform)}`}
          subtitle={a.name}
          dismissName={a.name}
          href="#settings/accounts"
          status="Check connection"
          detail={a.unavailable || 'Open connected accounts to review this connection.'}
          connection
          onDismiss={() => {
            dismiss(connectionNoticeKey(a));
            toast.success('Dismissed.');
          }}
        />
      ))}
      {failures.map((d) => (
        <DeliveryRow
          key={d.id}
          delivery={d}
          attention
          onDismiss={() => {
            dismiss(d.id);
            toast.success('Dismissed.');
          }}
        />
      ))}
    </section>
  );
}
