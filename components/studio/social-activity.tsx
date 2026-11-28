'use client';
import Image from 'next/image';
import { SocialVideo } from './social-video';
import { mergeSocialDeliveries } from '@/lib/social-state';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  LoaderCircle,
  RefreshCw,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { api } from '@/lib/client';
import { toast } from '@/lib/notifications';
import {
  deliveryLabel,
  FORMAT_NAMES,
  PLATFORM_NAMES,
  type SocialDelivery,
  type SocialDeliveryAction,
} from '@/lib/social-contract';
import { postText } from '@/lib/social-post-links';
import { copyCaption } from '@/lib/social-client';
import { PlatformMark } from './social-accounts';
import { SocialPostComments } from './social-post-comments';
import { useReadCache } from './read-cache';
import { ReadPlaceholder } from './read-placeholder';
import { openStudioView, useStudioLocation } from '@/hooks/use-studio-location';
import { clockTime, groupByDay, momentLabel } from '@/lib/moment-label';
import { accountLabel, platformName } from './inbox-parts';
import {
  activityRows,
  deliveryOutcome,
  matchesDeliveryFilter,
  needsDeliveryAttention,
  outcomeSummary,
  type DeliveryOutcome,
} from '@/lib/studio-overview';

export function DeliveryBadge({ delivery }: { delivery: SocialDelivery }) {
  const moving = [
    'queued',
    'submitting',
    'publishing',
    'retrying',
    'unconfirmed',
    'cancelling',
    'deleting',
  ].includes(delivery.status);
  return (
    <span className={'social-status social-status-' + delivery.status}>
      {moving ? (
        <LoaderCircle size={12} className="animate-spin" />
      ) : delivery.status === 'published' ? (
        <Check size={12} />
      ) : delivery.status === 'scheduled' ? (
        <Clock3 size={12} />
      ) : null}
      {deliveryLabel(delivery)}
    </span>
  );
}
/** The post's own artwork with its platform at the corner, or the platform alone. */
export function PostThumb({ delivery, mark = true }: { delivery: SocialDelivery; mark?: boolean }) {
  const art = delivery.media.find((media) => media.kind === 'image');
  return (
    <span className="event-post-thumb" data-art={art ? '' : undefined}>
      {art && (
        <Image
          unoptimized
          width={art.width}
          height={art.height}
          src={'/api/assets/' + encodeURIComponent(art.id)}
          alt=""
          loading="lazy"
        />
      )}
      {mark && <PlatformMark platform={delivery.account.platform} small />}
    </span>
  );
}
type DeliveryProps = {
  delivery: SocialDelivery;
  onUpdate?: (delivery: SocialDelivery, action: SocialDeliveryAction) => void;
};

const DELIVERY_SENTENCES: Record<SocialDelivery['status'], (platform: string) => string> = {
  queued: (p) => `Queued for ${p}`,
  submitting: (p) => `Sending to ${p}`,
  scheduled: (p) => `Scheduled for ${p}`,
  publishing: (p) => `Going live on ${p}`,
  retrying: (p) => `Retrying ${p} automatically`,
  published: (p) => `Live on ${p}`,
  failed: (p) => `Couldn’t post to ${p}`,
  unconfirmed: (p) => `Checking delivery on ${p}`,
  cancelling: (p) => `Cancelling on ${p}`,
  cancelled: (p) => `Cancelled on ${p}`,
  deleting: (p) => `Removing from ${p}`,
  deleted: (p) => `Removed from ${p}`,
};

/** Only what still needs the host's eye carries a mark: a scheduled post's clock and a failure. */
const OUTCOME_MARKS: Partial<Record<DeliveryOutcome, [LucideIcon, 'failed' | undefined]>> = {
  scheduled: [Clock3, undefined],
  failed: [TriangleAlert, 'failed'],
};

const deliveryDate = (d: SocialDelivery) => new Date(d.scheduledAt ?? d.publishedAt ?? d.createdAt);

/** Inside a day group the day is already named, so every row prints only its clock time. */
function DeliveryWhen({ delivery: d }: { delivery: SocialDelivery }) {
  const at = deliveryDate(d);
  return (
    <time className="social-delivery-time" dateTime={at.toISOString()} title={momentLabel(at)}>
      {clockTime(at)}
    </time>
  );
}

const OUTCOME_WORDS: Record<DeliveryOutcome, string> = {
  live: 'Live',
  scheduled: 'Scheduled',
  sending: 'Sending',
  failed: 'Failed',
  removed: 'Removed',
  cancelled: 'Cancelled',
};

/** "Live on X", "Live on X and LinkedIn" or "Live on 3 accounts"; when the posts ended
 * differently, each outcome with its count instead ("1 live · 1 failed"). */
function rowSentence(deliveries: readonly SocialDelivery[]): ReactNode[] {
  const outcomes = outcomeSummary(deliveries);
  if (outcomes.length > 1)
    return outcomes.map(({ outcome, count }) => (
      <span key={outcome} data-tone={outcome === 'failed' ? 'attention' : undefined}>
        {count} {OUTCOME_WORDS[outcome].toLowerCase()}
      </span>
    ));
  const accounts = new Set(deliveries.map((d) => d.account.id)).size;
  const platforms = [...new Set(deliveries.map((d) => platformName(d.account.platform)))];
  const place = accounts > 2 || platforms.length < accounts ? `${accounts} accounts` : platforms.join(' and ');
  return [DELIVERY_SENTENCES[deliveries[0].status](place), ...(deliveries.length > accounts ? [`${deliveries.length} posts`] : [])];
}

/** The row's second line: what happened, then where (one account's name, the format, Sandbox). */
function RowLine({ deliveries }: { deliveries: readonly SocialDelivery[] }) {
  const [latest] = deliveries;
  const outcomes = new Set(deliveries.map(deliveryOutcome));
  const mark = outcomes.has('failed') ? OUTCOME_MARKS.failed : outcomes.size === 1 ? OUTCOME_MARKS[deliveryOutcome(latest)] : undefined;
  const [Icon, tone] = mark ?? [];
  const single = new Set(deliveries.map((d) => d.account.id)).size === 1;
  const parts = [
    ...rowSentence(deliveries),
    single ? accountLabel(latest.account.name, latest.account.platform) : '',
    deliveries.every((d) => d.format === latest.format) && latest.format !== 'post' ? FORMAT_NAMES[latest.format] : '',
    deliveries.some((d) => d.sandbox) ? 'Sandbox' : '',
  ].filter(Boolean);
  return (
    <span className="social-delivery-sentence" data-tone={tone}>
      {Icon && <Icon size={14} aria-hidden="true" />}
      <span>{parts.flatMap((part, index) => (index ? [' · ', part] : [part]))}</span>
    </span>
  );
}

/** A post inside an event's row: its account (or its caption when the row has one account), its own
 * outcome when the row's are mixed, and when. */
function GroupedDelivery({
  delivery: d,
  onUpdate,
  accounts,
  mixed,
}: DeliveryProps & { accounts: boolean; mixed: boolean }) {
  const outcome = deliveryOutcome(d);
  return (
    <Dialog>
      <article className="social-delivery" data-status={d.status} data-nested="">
        <DialogTrigger className="social-delivery-summary" title={d.error ?? undefined}>
          <PostThumb delivery={d} />
          <span className="social-delivery-name">
            <span className="social-delivery-caption-line" dir="auto">
              {accounts
                ? [platformName(d.account.platform), accountLabel(d.account.name, d.account.platform)].filter(Boolean).join(' · ')
                : d.caption.split('\n').find((line) => line.trim()) || d.label || FORMAT_NAMES[d.format]}
            </span>
          </span>
          <span className="social-delivery-outcome">
            {mixed && <span data-tone={outcome === 'failed' ? 'attention' : undefined}>{OUTCOME_WORDS[outcome]}</span>}
            <DeliveryWhen delivery={d} />
          </span>
        </DialogTrigger>
      </article>
      <DeliveryDialog delivery={d} onUpdate={onUpdate} />
    </Dialog>
  );
}

function DeliveryDialog({ delivery: d, onUpdate }: DeliveryProps) {
  return (
    <DialogContent className="social-insight-dialog">
      <DialogHeader>
        <DialogTitle>{d.designName}</DialogTitle>
        <DialogDescription>
          {PLATFORM_NAMES[d.account.platform]} · {d.account.name}
        </DialogDescription>
      </DialogHeader>
      <DeliveryDetail delivery={d} onUpdate={onUpdate} />
    </DialogContent>
  );
}

/** One event's posts that day as one row: its own poster, the event's name, what happened and the
 * newest post's time. A single post opens its detail; several open to each post. */
function ActivityRow({ deliveries, onUpdate }: { deliveries: SocialDelivery[]; onUpdate?: DeliveryProps['onUpdate'] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const [latest] = deliveries;
  const accounts = new Set(deliveries.map((d) => d.account.id)).size;
  const platforms = new Set(deliveries.map((d) => d.account.platform)).size;
  const face = (
    <>
      <PostThumb delivery={latest} mark={platforms === 1} />
      <span className="social-delivery-name">
        <strong className="social-delivery-title">{latest.designName}</strong>
        <RowLine deliveries={deliveries} />
      </span>
    </>
  );
  if (deliveries.length === 1)
    return (
      <Dialog>
        <article className="social-delivery" data-status={latest.status}>
          <DialogTrigger className="social-delivery-summary" title={latest.error ?? undefined}>
            {face}
            <DeliveryWhen delivery={latest} />
          </DialogTrigger>
        </article>
        <DeliveryDialog delivery={latest} onUpdate={onUpdate} />
      </Dialog>
    );
  const mixed = new Set(deliveries.map(deliveryOutcome)).size > 1;
  return (
    <div className="social-delivery-run" data-open={open || undefined}>
      <article className="social-delivery" data-status={latest.status}>
        <button
          type="button"
          className="social-delivery-summary"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {face}
          <span className="social-delivery-run-end">
            <DeliveryWhen delivery={latest} />
            <ChevronDown size={16} aria-hidden="true" className="social-delivery-chevron" />
          </span>
        </button>
      </article>
      {open && (
        <div id={id} className="social-delivery-run-items">
          {deliveries.map((d) => (
            <GroupedDelivery key={d.id} delivery={d} onUpdate={onUpdate} accounts={accounts > 1} mixed={mixed} />
          ))}
        </div>
      )}
    </div>
  );
}

/** A day's posts as rows, one per event (see activityRows). */
export function DeliveryRows({ deliveries, onUpdate }: { deliveries: readonly SocialDelivery[]; onUpdate?: DeliveryProps['onUpdate'] }) {
  return activityRows(deliveries).map((row) => <ActivityRow key={row[0].designId ?? row[0].designName} deliveries={row} onUpdate={onUpdate} />);
}

export function DeliveryDetail({
  delivery: d,
  onUpdate,
  performance,
  route = false,
}: DeliveryProps & { performance?: ReactNode; route?: boolean }) {
  const cache = useReadCache();
  const location = useStudioLocation();
  const [busy, setBusy] = useState('');
  const actionLock = useRef(false);
  const [confirm, setConfirm] = useState<
    'cancel' | 'delete' | 'mark-deleted' | null
  >(null);
  const [localView, setLocalView] = useState(
    performance ? 'performance' : 'post',
  );
  const view = route ? (location.params.get('section') ?? 'post') : localView;
  const setView = (section: string) =>
    route
      ? openStudioView('publishing', 'activity', { ...location.query, section })
      : setLocalView(section);
  const canMarkDeleted = ['published', 'deleting'].includes(d.status);
  const activeView =
    view === 'comments' && d.status !== 'published' ? 'post' : view;
  async function act(action: SocialDeliveryAction) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(action);
    try {
      const result = await api<{ delivery: SocialDelivery }>(
        '/api/publish/' + d.id,
        {
          method: 'POST',
          body: JSON.stringify({ action, requestId: crypto.randomUUID() }),
        },
      );
      cache.invalidate('/api/publish/' + d.id);
      cache.invalidatePrefix('/api/publish?');
      cache.invalidatePrefix('activity:');
      onUpdate?.(result.delivery, action);
      setConfirm(null);
      if (action === 'refresh')
        toast.success('Checking the latest post status');
      if (action === 'hide') toast.success('Post removed from view');
      if (action === 'dismiss') toast.success('Notification dismissed');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      actionLock.current = false;
      setBusy('');
    }
  }
  return (
    <div className="social-delivery-reader" data-view={activeView}>
      <div className="social-insight-navigation">
        <fieldset className="ds-segmented social-view-tabs" aria-label="Post views">
          {performance && (
            <button
              aria-pressed={activeView === 'performance'}
              onClick={() => setView('performance')}
            >
              Performance
            </button>
          )}
          <button
            aria-pressed={activeView === 'post'}
            onClick={() => setView('post')}
          >
            Post
          </button>
          {d.status === 'published' && (
            <button
              aria-pressed={activeView === 'comments'}
              data-prefetch-read={'/api/publish/' + d.id + '/comments?page=1'}
              data-prefetch-key={'comments:' + d.id}
              onClick={() => setView('comments')}
            >
              Comments
            </button>
          )}
        </fieldset>
        <DeliveryBadge delivery={d} />
      </div>
      {d.sandbox && activeView !== 'comments' && (
        <p className="social-sandbox">
          Sandbox · Simulated post and engagement
        </p>
      )}
      {d.error && (
        <p
          role="alert"
          className={
            'social-notice' + (d.status === 'failed' ? ' social-error' : '')
          }
        >
          {d.error}
        </p>
      )}
      {activeView === 'performance' ? (
        performance
      ) : activeView === 'comments' ? (
        <SocialPostComments key={d.id} delivery={d} />
      ) : (
        <div className="social-delivery-detail">
          <div className="social-post-layout">
            {d.media.length > 0 && (
              <div className="social-delivery-media">
                {d.media.map((m) =>
                  m.kind === 'image' ? (
                    <Image
                      unoptimized
                      width={m.width}
                      height={m.height}
                      key={m.id}
                      src={'/api/assets/' + m.id}
                      alt={m.name}
                      loading="lazy"
                    />
                  ) : (
                    <SocialVideo
                      key={m.id}
                      src={'/api/assets/' + m.id}
                      controls
                      preload="metadata"
                      aria-label={m.name}
                    />
                  ),
                )}
              </div>
            )}
            <div className="social-post-copy">
              <div className="social-post-caption-heading">
                <span className="social-muted">
                  {FORMAT_NAMES[d.format]} · {d.label}
                </span>
                {d.caption && (
                  <Tooltip>
                    <TooltipTrigger
                      data-slot="button"
                      render={
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Copy caption"
                          onClick={() =>
                            void copyCaption(d.caption)
                              .then(() => toast.success('Caption copied'))
                              .catch((e) => toast.error(e.message))
                          }
                        />
                      }
                    >
                      <Copy size={16} />
                    </TooltipTrigger>
                    <TooltipContent role="tooltip">Copy caption</TooltipContent>
                  </Tooltip>
                )}
              </div>
              {d.caption && (
                <div className="social-delivery-caption">
                  <p dir="auto">{postText(d.caption, d.link ?? undefined)}</p>
                </div>
              )}
              <dl className="social-post-timestamps">
                {d.scheduledAt && (
                  <div>
                    <dt>Scheduled</dt>
                    <dd>
                      <time dateTime={d.scheduledAt}>
                        {momentLabel(d.scheduledAt)}
                      </time>
                    </dd>
                  </div>
                )}
                {d.publishedAt && (
                  <div>
                    <dt>Published</dt>
                    <dd>
                      <time dateTime={d.publishedAt}>
                        {momentLabel(d.publishedAt)}
                      </time>
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Checked</dt>
                  <dd>
                    {d.lastCheckedAt ? (
                      <time dateTime={d.lastCheckedAt}>
                        {momentLabel(d.lastCheckedAt)}
                      </time>
                    ) : (
                      'Pending'
                    )}
                  </dd>
                </div>
              </dl>
              <div className="social-delivery-actions">
                {needsDeliveryAttention(d) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!!busy}
                    onClick={() => void act('dismiss')}
                  >
                    {busy === 'dismiss'
                      ? 'Dismissing…'
                      : 'Dismiss notification'}
                  </Button>
                )}
                {d.permalink && (
                  <a
                    className="social-post-link"
                    href={d.permalink}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View post <ArrowUpRight size={15} />
                  </a>
                )}
                {d.canRetry && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!!busy}
                    onClick={() => void act('retry')}
                  >
                    {busy === 'retry' ? 'Retrying…' : 'Retry delivery'}
                  </Button>
                )}
                {!['deleted', 'cancelled'].includes(d.status) && (
                  <Tooltip>
                    <TooltipTrigger
                      data-slot="button"
                      render={
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={!!busy}
                          aria-label="Check post status"
                          onClick={() => void act('refresh')}
                        />
                      }
                    >
                      <RefreshCw
                        size={16}
                        className={busy === 'refresh' ? 'animate-spin' : ''}
                      />
                    </TooltipTrigger>
                    <TooltipContent role="tooltip">
                      Check post status
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>
              {d.status === 'deleted' && (
                <p className="social-notice">
                  {d.deletionSource === 'user'
                    ? 'You marked this post as deleted.'
                    : 'Deletion confirmed by the platform.'}
                </p>
              )}
              {(d.canCancel || d.canDelete || d.canHide || canMarkDeleted) && (
                <details className="social-post-management">
                  <summary>Manage post</summary>
                  {d.account.platform === 'instagram' && canMarkDeleted && (
                    <p className="social-footnote">
                      Delete this post in Instagram, then mark it as deleted
                      here.
                    </p>
                  )}
                  <div className="social-delivery-actions">
                    {d.canCancel && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!!busy}
                        onClick={() => setConfirm('cancel')}
                      >
                        Cancel delivery
                      </Button>
                    )}
                    {d.canDelete && (
                      <Button
                        className="social-delete-action"
                        variant="ghost"
                        size="sm"
                        disabled={!!busy}
                        onClick={() => setConfirm('delete')}
                      >
                        Delete post
                      </Button>
                    )}
                    {d.canHide && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!!busy}
                        onClick={() => void act('hide')}
                      >
                        {busy === 'hide' ? 'Removing…' : 'Remove from view'}
                      </Button>
                    )}
                    {canMarkDeleted && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!!busy}
                        onClick={() => setConfirm('mark-deleted')}
                      >
                        Mark as deleted externally
                      </Button>
                    )}
                  </div>
                </details>
              )}
              {confirm &&
                ((confirm === 'delete' && d.canDelete) ||
                  (confirm === 'cancel' && d.canCancel) ||
                  (confirm === 'mark-deleted' && canMarkDeleted)) && (
                  <fieldset
                    className="social-delivery-confirm"
                    aria-label="Confirm post action"
                  >
                    <p>
                      {confirm === 'cancel'
                        ? 'Cancel this delivery?'
                        : confirm === 'delete'
                          ? `Permanently delete this post from ${PLATFORM_NAMES[d.account.platform]}? This cannot be undone.`
                          : `Have you already deleted this post on ${PLATFORM_NAMES[d.account.platform]}? This only updates its status in Irsal.`}
                    </p>
                    <div className="social-delivery-actions">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!!busy}
                        onClick={() => setConfirm(null)}
                      >
                        Never mind
                      </Button>
                      <Button
                        className={
                          confirm === 'delete' ? 'social-delete-action' : ''
                        }
                        variant="outline"
                        size="sm"
                        disabled={!!busy}
                        onClick={() => void act(confirm)}
                      >
                        {busy
                          ? 'Saving…'
                          : confirm === 'cancel'
                            ? 'Cancel delivery'
                            : confirm === 'delete'
                              ? `Delete from ${PLATFORM_NAMES[d.account.platform]}`
                              : 'Yes, mark as deleted'}
                      </Button>
                    </div>
                  </fieldset>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
function ActivityDetail({
  id,
  filter,
  items,
  onUpdate,
}: {
  id: string;
  filter: string;
  items: SocialDelivery[];
  onUpdate: (delivery: SocialDelivery) => void;
}) {
  const known = items.find((d) => d.id === id);
  const cache = useReadCache();
  const [loaded, setLoaded] = useState<SocialDelivery | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (known) return;
    const controller = new AbortController();
    const url = '/api/publish/' + encodeURIComponent(id);
    void cache
      .read(
        url,
        (sharedSignal) =>
          api<{ delivery: SocialDelivery }>(url, { signal: sharedSignal }),
        retry > 0,
        controller.signal,
      )
      .then((r) => {
        if (!controller.signal.aborted) {
          setLoaded(r.delivery);
          setError('');
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [id, known, retry, cache]);
  const delivery = known ?? (loaded?.id === id ? loaded : null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) openStudioView('publishing', 'activity', { filter });
      }}
    >
      <DialogContent className="social-insight-dialog">
        <DialogHeader>
          <DialogTitle>{delivery?.designName ?? 'Post details'}</DialogTitle>
          <DialogDescription>
            {delivery
              ? delivery.account.name +
                ' · ' +
                PLATFORM_NAMES[delivery.account.platform]
              : 'Delivery receipt'}
          </DialogDescription>
        </DialogHeader>
        {delivery ? (
          <DeliveryDetail
            key={id}
            route
            delivery={delivery}
            onUpdate={(next) => {
              setLoaded(next);
              onUpdate(next);
            }}
          />
        ) : error ? (
          <div role="alert">
            <p>{error}</p>
            <Button variant="outline" onClick={() => setRetry((v) => v + 1)}>
              Try again
            </Button>
          </div>
        ) : (
          <ReadPlaceholder label="Opening post" />
        )}
      </DialogContent>
    </Dialog>
  );
}

const noDeliveries: SocialDelivery[] = [];
const EMPTY_FILTER: Record<string, string> = {
  all: 'No posts',
  scheduled: 'Nothing upcoming',
  published: 'Nothing published yet',
  attention: 'Nothing needs attention',
  deleted: 'No deleted posts',
};

export function SocialActivity({ onCompose }: { onCompose?: () => void }) {
  const cache = useReadCache();
  const { params } = useStudioLocation();
  const requestedFilter = params.get('filter') ?? 'all';
  const filter = [
    'all',
    'attention',
    'scheduled',
    'published',
    'deleted',
  ].includes(requestedFilter)
    ? requestedFilter
    : 'all';
  const cacheKey = 'activity:all:' + filter;
  const [cached] = useState(() =>
    cache.peek<{
      items: SocialDelivery[];
      cursor: string | null;
    }>(cacheKey),
  );
  const [items, setItems] = useState<SocialDelivery[]>(() =>
      cached?.items ?? noDeliveries,
    ),
    [cursor, setCursor] = useState<string | null>(cached?.cursor ?? null);
  const [loading, setLoading] = useState(!cached),
    [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const refreshLock = useRef(false);
  const loadedFirst = useRef(!!cached);
  const tracked = useRef<string[]>([]);
  const generation = useRef(0);
  const scope = useRef(cacheKey);
  const [cohort, setCohort] = useState(cacheKey);
  if (cohort !== cacheKey) {
    const prepared = cache.peek<{
      items: SocialDelivery[];
      cursor: string | null;
    }>(cacheKey);
    const nextItems = prepared?.items ?? noDeliveries;
    setCohort(cacheKey);
    setItems(nextItems);
    setCursor(prepared?.cursor ?? null);
    setLoading(!prepared);
    setError('');
  }
  useEffect(() => {
    if (scope.current === cacheKey && loadedFirst.current)
      cache.remember(cacheKey, { items, cursor });
  }, [items, cursor, cache, cacheKey]);
  useEffect(() => {
    tracked.current = items.filter((d) => !d.hiddenAt).map((d) => d.id);
  }, [items]);
  const activeRead = useRef<AbortController | null>(null);
  const refresh = useCallback(
    async (next?: string, signal?: AbortSignal) => {
      if (signal?.aborted) return;
      activeRead.current?.abort();
      const controller = new AbortController();
      activeRead.current = controller;
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      if (scope.current !== cacheKey) {
        const prepared = cache.peek<{
          items: SocialDelivery[];
          cursor: string | null;
        }>(cacheKey);
        scope.current = cacheKey;
        loadedFirst.current = !!prepared;
        tracked.current = (prepared?.items ?? noDeliveries)
          .filter((d) => !d.hiddenAt)
          .map((d) => d.id);
      }
      const q = new URLSearchParams({ filter });
      if (next) q.set('cursor', next);
      const version = ++generation.current;
      try {
        type Page = {
          deliveries: SocialDelivery[];
          updates: SocialDelivery[];
          nextCursor: string | null;
        };
        const chunks: string[][] = [];
        if (!next)
          for (let i = 0; i < tracked.current.length; i += 200)
            chunks.push(tracked.current.slice(i, i + 200));
        if (!chunks.length) chunks.push([]);
        const results = await Promise.all(
          chunks.map((ids) => {
            const query = new URLSearchParams(q);
            if (ids.length) query.set('tracked', ids.join(','));
            if (!loadedFirst.current && !next && !ids.length)
              return cache
                .read<{ items: SocialDelivery[]; cursor: string | null }>(
                  cacheKey,
                  async (sharedSignal) => {
                    const first = await api<Page>('/api/publish?' + query, {
                      signal: sharedSignal,
                    });
                    return {
                      items: first.deliveries,
                      cursor: first.nextCursor,
                    };
                  },
                  false,
                  controller.signal,
                )
                .then((first) => ({
                  deliveries: first.items,
                  updates: [],
                  nextCursor: first.cursor,
                }));
            const url = '/api/publish?' + query;
            return next
              ? cache.read(
                  url,
                  (sharedSignal) => api<Page>(url, { signal: sharedSignal }),
                  false,
                  controller.signal,
                )
              : api<Page>(url, { signal: controller.signal });
          }),
        );
        if (version !== generation.current || controller.signal.aborted) return;
        const result = results[0];
        setItems((previous) =>
          mergeSocialDeliveries(
            previous,
            results.flatMap((page) => [
              ...page.deliveries,
              ...(page.updates ?? []),
            ]),
          ),
        );
        if (next || !loadedFirst.current) setCursor(result.nextCursor);
        loadedFirst.current = true;
        setError('');
      } catch (e) {
        if (version === generation.current && !controller.signal.aborted)
          setError((e as Error).message);
      } finally {
        if (version === generation.current && !controller.signal.aborted)
          setLoading(false);
        signal?.removeEventListener('abort', abort);
        if (activeRead.current === controller) activeRead.current = null;
      }
    },
    [filter, cache, cacheKey],
  );
  const cancelPending = useCallback(() => {
    generation.current++;
    activeRead.current?.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted)
        void refresh(undefined, controller.signal);
    });
    const check = () => {
      if (document.visibilityState === 'visible')
        void refresh(undefined, controller.signal);
    };
    const timer = setInterval(check, 8000);
    window.addEventListener('online', check);
    return () => {
      cancelPending();
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('online', check);
    };
  }, [refresh, cancelPending]);
  const manualRefresh = async (next?: string) => {
    if (refreshLock.current) return;
    refreshLock.current = true;
    setRefreshing(true);
    try {
      await refresh(next);
    } finally {
      refreshLock.current = false;
      setRefreshing(false);
    }
  };
  // Newest moment first, so each day forms one group even when a scheduled post was created earlier.
  const visible = items
    .filter((d) => matchesDeliveryFilter(d, filter))
    .sort((a, b) => deliveryDate(b).getTime() - deliveryDate(a).getTime());
  const now = new Date();
  const days = groupByDay(visible, deliveryDate, now);
  return (
    <div className="social-activity">
      {error && (
        <p className="social-notice social-error" role="alert">
          {error}{' '}
          <Button variant="ghost" size="sm" onClick={() => void refresh()}>
            Try again
          </Button>
        </p>
      )}
      {loading ? (
        <ReadPlaceholder label="Loading your deliveries…" />
      ) : !visible.length ? (
        <div className="social-empty">
          <h3>{items.length ? EMPTY_FILTER[filter] : 'Nothing shared yet'}</h3>
          {onCompose && !items.length && (
            <Button data-prefetch-href="#events" onClick={onCompose}>
              Prepare a post
            </Button>
          )}
        </div>
      ) : (
        <div className="social-deliveries">
          {days.map((day) => (
            <section
              key={day.key}
              className="ibx-day-group"
              aria-labelledby={'activity-day-' + day.key}
            >
              <h3 id={'activity-day-' + day.key} className="ibx-day-label">
                {day.label}
              </h3>
              <DeliveryRows
                deliveries={day.items}
                onUpdate={(next) => {
                  generation.current++;
                  setLoading(false);
                  setItems((previous) =>
                    mergeSocialDeliveries(previous, [next]),
                  );
                }}
              />
            </section>
          ))}
        </div>
      )}
      {cursor && (
        <Button
          variant="ghost"
          size="sm"
          className="inbox-earlier"
          disabled={refreshing}
          data-prefetch-read={
            '/api/publish?' + new URLSearchParams({ filter, cursor })
          }
          onClick={() => void manualRefresh(cursor)}
        >
          Load earlier posts
        </Button>
      )}
      {params.get('post') && (
        <ActivityDetail
          id={params.get('post')!}
          filter={filter}
          items={items}
          onUpdate={(next) => {
            generation.current++;
            cache.invalidatePrefix('/api/publish');
            cache.invalidatePrefix('/api/social/analytics');
            setItems((previous) => mergeSocialDeliveries(previous, [next]));
          }}
        />
      )}
    </div>
  );
}
