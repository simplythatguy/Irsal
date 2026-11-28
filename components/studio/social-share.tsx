'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Layers,
  Link2,
  LoaderCircle,
  Plus,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { LoadingIndicator } from '@/components/loading-indicator';
import {
  resolvedShareAccounts,
  shareConnectionChoices,
  type ShareAccountChoice,
} from '@/lib/share-account-choice';
import { shareSelection } from '@/lib/share-preparation';
import {
  shareCarouselInferenceScope,
  validShareCarouselInference,
} from '@/lib/share-carousel-inference';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useStudioLocation, openStudioHash } from '@/hooks/use-studio-location';
import { studioNavigationHref } from '@/lib/studio-navigation';
import { useCachedRead } from '@/hooks/use-cached-read';
import { useShareReviewMedia } from '@/hooks/use-share-review-media';
import { api } from '@/lib/client';
import { toast } from '@/lib/notifications';
import { socialPosterBlob } from '@/lib/social-client';
import { download, exportPng } from '@/lib/export';
import { canvasesFor, eventPosterCanvas } from '@/lib/canvases';
import { captionSource, eventFingerprint } from '@/lib/event-content';
import {
  dimensions,
  type Campaign,
  type Destination,
  type Format,
} from '@/lib/document';
import {
  PLATFORM_NAMES,
  captionLimit,
  captionLength,
  publishRequestSchema,
  supportsCaption,
  targetIssues,
  type PublishRequest,
  type PublishTarget,
  type SocialAccount,
  type SocialBatch,
  type SocialDelivery,
  type SocialPlatform,
} from '@/lib/social-contract';
import {
  applyShareCaption,
  retireAcceptedShareDraft,
  applyShareReviewIntent,
  orderedShareAccounts,
  reviewDestinations,
  reviewIntentFor,
  setShareAccount,
  setShareType,
  shareCaptionScope,
  shareOptionsFor,
  sharePostType,
  shareTypesFor,
  syncShareGroups,
  ShareWorkQueue,
  SHARE_TYPE_NAMES,
  type ShareLocationEditorProps,
  type SharePostType,
  type ShareReviewIntent,
} from '@/lib/share-review';
import {
  eventPagePath,
  postLinkLimit,
  reviewPostText,
} from '@/lib/social-post-links';
import type { EventRegistration } from '@/lib/event-operations';
import { type Services } from './campaign-panels';
import { useReadCache } from './read-cache';
import { ConnectionDialog } from './social-accounts';
import { Poster } from './poster';
import { SharePreview } from './social-preview';
import { ShareAccountAvatar } from './share-account-avatar';
import { SocialPlatformIcon } from './social-platform-icon';
import { ShareAudioPicker } from './share-audio-picker';
import { SharePostOptions } from './share-post-options';
import { SharePosterDialog } from './share-poster-dialog';
import { ShareScheduleDialog } from './share-schedule-dialog';
import { ShareReceipts } from './share-receipts';
import { useCopyLink } from './event-outreach';
import { CarouselGroupsDialog } from './carousel-groups-dialog';
import { shareConnectReturnTo } from '@/lib/social-connect-return';
import {
  shareResultHeading,
  shareReviewOutcome,
  type ShareReviewOperation,
} from '@/lib/share-review-outcome';
import feedback from './social-feedback.module.css';

export type PublishPanelProps = {
  campaign: Campaign;
  onChange: (fn: (campaign: Campaign) => Campaign) => void;
  accounts: SocialAccount[];
  services: Services;
  onRefreshAccounts: () => Promise<void>;
  onSave: () => Promise<Campaign>;
  onExport: () => void;
  onDetails: () => void;
  onBack: () => void;
  onGenerateFormat: (
    format: Format,
    sourceId: string,
    destinationId?: string,
  ) => void;
  hasActivity: boolean | null;
  onActivityCreated: () => void;
  generatingDesign: boolean;
  accountChoice: ShareAccountChoice;
  onRetryAccountChoice: () => Promise<void>;
  onManageGroups?: () => void;
  renderLocation?: (props: ShareLocationEditorProps) => ReactNode;
  onReviewIntent?: (intent: ShareReviewIntent | null) => void;
  reviewIntent?: ShareReviewIntent | null;
  /** On phones the review's actions pin below the page scroll, in this element. */
  actionSlot?: HTMLElement | null;
};

type ReceiptPage = { deliveries: SocialDelivery[]; updates?: SocialDelivery[] };
const SHARE_STEPS = ['share.accounts', 'share.types', 'share.review'] as const;
const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Please try again.';
function reducedMotion() {
  return (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    !!document.querySelector('[data-reduce-motion="true"]')
  );
}

function ShareOptionsDisclosure({
  children,
  invalid,
}: {
  children: ReactNode;
  invalid: boolean;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (invalid && disclosure.current) disclosure.current.open = true;
  }, [invalid]);
  return (
    <details className="share-options-disclosure" ref={disclosure}>
      <summary>Post options</summary>
      {children}
    </details>
  );
}

/** An icon button whose name also shows on hover and keyboard focus. */
function TipButton({ tip, ...props }: ComponentProps<typeof Button> & { tip: string }) {
  return (
    <Tooltip>
      <TooltipTrigger data-slot="button" render={<Button aria-label={tip} {...props} />} />
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}

function ShareAccountIdentity({
  account,
  className,
}: {
  account: SocialAccount;
  className: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        className={className}
        aria-label={`${PLATFORM_NAMES[account.platform]} account ${account.name}`}
      >
        <ShareAccountAvatar account={account} platformOnly />
      </TooltipTrigger>
      <TooltipContent>
        {account.name}
        {account.username ? ` · ${account.username}` : ''}
        {' · '}
        {PLATFORM_NAMES[account.platform]}
      </TooltipContent>
    </Tooltip>
  );
}

export function PublishPanel(props: PublishPanelProps) {
  return <ShareFlow key={props.campaign.id} {...props} />;
}

function ShareFlow({
  campaign,
  onChange,
  accounts: allAccounts,
  services,
  onRefreshAccounts,
  onSave,
  onExport,
  onDetails,
  onBack,
  onGenerateFormat,
  hasActivity,
  onActivityCreated,
  generatingDesign,
  accountChoice,
  onRetryAccountChoice,
  onManageGroups,
  onReviewIntent,
  reviewIntent,
  actionSlot,
}: PublishPanelProps) {
  const cache = useReadCache();
  const shareLocation = useStudioLocation();
  const { params } = shareLocation;
  const step = Math.max(
    0,
    Math.min(2, Math.trunc(Number(params.get('step')) || 0)),
  );
  const accountsReady =
    accountChoice.status === 'resolved' &&
    accountChoice.eventId === campaign.id &&
    accountChoice.organizationId === (campaign.campaignId ?? null);
  const accounts = resolvedShareAccounts(campaign, allAccounts, accountChoice);
  const connectionChoices = shareConnectionChoices(
    campaign,
    allAccounts,
    accountChoice,
  );
  const selected = orderedShareAccounts(
    accounts,
    campaign.shareDraft?.accountIds ?? [],
  );
  const destinations = reviewDestinations(campaign, accounts);
  const [reviewId, setReviewId] = useState('');
  const current =
    destinations.find((d) => d.id === reviewId) ?? destinations[0];
  const account = accounts.find((a) => a.id === current?.accountId);
  const type = current ? sharePostType(current) : 'post';
  const campaignRef = useRef(campaign);
  useLayoutEffect(() => {
    campaignRef.current = campaign;
  }, [campaign]);
  const mounted = useRef(true),
    sending = useRef(false),
    drafting = useRef(new Set<string>()),
    edits = useRef(new Map<string, number>());
  const inferred = useRef(
    new Map<string, { scope: string; obsolete: boolean }>(),
  );
  const carouselAccounts = useRef({ allAccounts, accountChoice });
  useLayoutEffect(() => {
    carouselAccounts.current = { allAccounts, accountChoice };
    for (const [id, request] of inferred.current) {
      if (
        shareCarouselInferenceScope(campaign, id, allAccounts, accountChoice)
          ?.key !== request.scope
      )
        request.obsolete = true;
    }
  }, [campaign, allAccounts, accountChoice]);
  useLayoutEffect(() => {
    const requests = inferred.current;
    return () => requests.clear();
  }, []);
  const [queue] = useState(
    () =>
      cache.peekState<ShareWorkQueue>('share:work-queue') ??
      cache.rememberState('share:work-queue', new ShareWorkQueue()),
  );
  const [generating, setGenerating] = useState<string[]>([]),
    [inferring, setInferring] = useState<string[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [invalidOptionsId, setInvalidOptionsId] = useState('');
  const currentDestinationId = current?.id ?? '';
  const onOptionsValidity = (valid: boolean) =>
    setInvalidOptionsId((before) =>
      valid
        ? before === currentDestinationId
          ? ''
          : before
        : currentDestinationId,
    );
  const [connect, setConnect] = useState(false),
    [reconnect, setReconnect] = useState<SocialAccount>();
  const [connectPlatform, setConnectPlatform] = useState<SocialPlatform>();
  const [accountCheckTime] = useState(() => Date.now());
  const [identityAccountId, setIdentityAccountId] = useState('');
  const identityAccount = accountsReady
    ? accounts.find((choice) => choice.id === identityAccountId)
    : undefined;
  if (identityAccountId && !identityAccount) setIdentityAccountId('');
  const identityTrigger = useRef<HTMLButtonElement | null>(null);
  const accountPointer = useRef('');
  const identitySelected = selected.some(
    (choice) => choice.id === identityAccountId,
  );
  const identityUnavailable =
    !!identityAccount &&
    (identityAccount.status !== 'active' ||
      !!identityAccount.unavailable ||
      (!!identityAccount.expiresAt &&
        !(Date.parse(identityAccount.expiresAt) > accountCheckTime)));
  const connectionTrigger = useRef<HTMLButtonElement>(null);
  function openConnection(
    trigger: HTMLButtonElement,
    platform?: SocialPlatform,
    account?: SocialAccount,
  ) {
    connectionTrigger.current = trigger;
    setConnectPlatform(platform);
    setReconnect(account);
    setConnect(true);
  }
  const [groupsOpen, setGroupsOpen] = useState(false);
  const manageGroups =
    onManageGroups ??
    (() => {
      setPicker(false);
      setGroupsOpen(true);
    });
  const [picker, setPicker] = useState(false),
    [schedule, setSchedule] = useState(false);
  const postsHref =
    '#event/' + encodeURIComponent(campaign.id) + '/manage/posts';
  const root = useRef<HTMLDivElement>(null),
    heading = useRef<HTMLHeadingElement>(null);
  const origins = useRef(new Map<string, DOMRect>());
  const pendingKey = `irsal-send:${campaign.id}`;
  const [pending, setPending] = useState<PublishRequest | null>(() => {
    const saved = cache.peekState<PublishRequest>(pendingKey);
    if (saved) return saved;
    try {
      const raw = sessionStorage.getItem(pendingKey);
      if (!raw) return null;
      const parsed = publishRequestSchema.safeParse(JSON.parse(raw));
      return parsed.success && parsed.data.designId === campaign.id
        ? parsed.data
        : null;
    } catch {
      return null;
    }
  });
  const operationKey = 'share:review-operation:' + campaign.id;
  const [reviewSession, setReviewSession] = useState(() => ({
    operations: cache.peekState<ShareReviewOperation[]>(operationKey) ?? [],
    complete: cache.peekState<boolean>(operationKey + ':complete') ?? false,
  }));
  let currentSession = reviewSession;
  const reviewComplete = destinations.length === 0;
  if (
    accountsReady &&
    !busy &&
    !pending &&
    reviewSession.complete !== reviewComplete
  ) {
    currentSession = {
      operations: reviewSession.complete ? [] : reviewSession.operations,
      complete: reviewComplete,
    };
    setReviewSession(currentSession);
  }
  const operations = currentSession.operations;
  function rememberOperations(
    update: (rows: ShareReviewOperation[]) => ShareReviewOperation[],
  ) {
    setReviewSession((previous) => ({
      ...previous,
      operations: update(previous.operations),
    }));
  }
  useEffect(() => {
    cache.rememberState(operationKey, currentSession.operations);
    cache.rememberState(operationKey + ':complete', currentSession.complete);
  }, [cache, operationKey, currentSession]);
  const media = useShareReviewMedia(campaign, accounts, onChange);
  const receiptRead = useCachedRead<ReceiptPage>(
    `/api/publish?design=${campaign.id}&limit=100`,
  );
  const pageRead = useCachedRead<EventRegistration>(
    `/api/events/${campaign.id}/registration`,
  );
  const pagePath = pageRead.data ? eventPagePath(pageRead.data) : null;
  const pageLink = pagePath ? location.origin + pagePath : null;
  const pageCopy = useCopyLink(pageLink);
  const [receiptUpdates, setReceiptUpdates] = useState<SocialDelivery[]>([]);
  const receiptMap = new Map<string, SocialDelivery>();
  for (const receipt of [
    ...receiptUpdates,
    ...(receiptRead.data?.deliveries ?? []),
    ...(receiptRead.data?.updates ?? []),
  ]) {
    if (
      !receiptMap.has(receipt.id) ||
      receiptMap.get(receipt.id)!.updatedAt <= receipt.updatedAt
    )
      receiptMap.set(receipt.id, receipt);
  }
  const receipts = [...receiptMap.values()].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const outcome = shareReviewOutcome(operations, receipts, pending);
  const reviewIds = new Set(operations.flatMap((o) => o.deliveryIds));
  const reviewReceipts = receipts.filter((r) => reviewIds.has(r.id));
  const sent = outcome.total - outcome.cancelled - outcome.removed;
  // The receipt's next step is Invite only while email can go out, otherwise the page's link. The
  // read starts with the first send (Share's own hover prefetches it), so the review stays one GET.
  const invitationsUrl = `/api/events/${campaign.id}/invitations`;
  const invitations = useCachedRead<{ configuration?: { configured: boolean } }>(
    invitationsUrl,
    sent > 0 && campaign.id !== 'draft',
  );
  const canInvite = invitations.data?.configuration?.configured === true;
  const scheduledOnly =
    sent > 0 &&
    reviewReceipts.length === sent &&
    reviewReceipts.every((r) => r.status === 'scheduled');
  const result = shareResultHeading(outcome, {
    scheduledOnly,
    platforms: reviewReceipts.map((r) => PLATFORM_NAMES[r.account.platform]),
  });
  const hasPending = receipts.some((d) =>
    [
      'queued',
      'scheduled',
      'submitting',
      'publishing',
      'retrying',
      'unconfirmed',
      'cancelling',
      'deleting',
    ].includes(d.status),
  );
  const targetOptions = current ? shareOptionsFor(campaign, current) : null;
  const linkLimit =
    current && account
      ? postLinkLimit(
          account.platform,
          current.placement,
          targetOptions?.postType,
        )
      : null;
  const target: PublishTarget | null =
    current && account && targetOptions
      ? {
          id: current.id,
          accountId: account.id,
          format: current.placement,
          caption: supportsCaption(current.placement) ? current.caption : '',
          captionBasis: current.captionBasis ?? '',
          media: media.forDestination(current),
          options: targetOptions,
          ...(pageLink && !linkLimit ? { link: pageLink } : {}),
        }
      : null;
  const captionVisible =
    !!current && supportsCaption(current.placement) && type !== 'thumbnail';
  const stale =
    !!current &&
    captionVisible &&
    !!current.caption &&
    (current.captionBasis !== eventFingerprint(campaign) ||
      (!!current.options?.captionScope &&
        current.options.captionScope !== shareCaptionScope(campaign, current)));
  const issues =
    target && account
      ? targetIssues(target, account, !!services.socialSandbox)
      : [];
  const draftingCurrent = !!current && generating.includes(current.id);
  const ready =
    !!target &&
    services.publishing &&
    !pending &&
    !busy &&
    !draftingCurrent &&
    !stale &&
    invalidOptionsId !== current?.id &&
    !media.preparing &&
    // The reviewed post must show whether it carries the event link.
    (!!pageRead.data || !!pageRead.error) &&
    target.media.length === current?.canvasIds?.length &&
    !issues.length;
  const posters = canvasesFor(campaign).filter((c) => c.document.layers.length);
  const first = posters.find((c) => c.id === current?.canvasIds?.[0]);
  const intentJSON = current
    ? JSON.stringify(reviewIntentFor(campaign, current))
    : 'null';
  const externalJSON = JSON.stringify(reviewIntent ?? null);
  const lastExternal = useRef('');

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const groupScope = JSON.stringify(campaign.carouselGroups ?? []);
  useEffect(() => {
    onChange((c) => (c.id === campaign.id ? syncShareGroups(c) : c));
  }, [groupScope, campaign.id, onChange]);
  useEffect(() => {
    onReviewIntent?.(JSON.parse(intentJSON) as ShareReviewIntent | null);
  }, [intentJSON, onReviewIntent]);
  useEffect(() => {
    if (!accountsReady || lastExternal.current === externalJSON) return;
    const intent = JSON.parse(externalJSON) as ShareReviewIntent | null;
    if (
      intent?.eventId === campaign.id &&
      !accounts.some((a) => a.id === intent.accountId)
    )
      return;
    lastExternal.current = externalJSON;
    if (intent?.eventId === campaign.id)
      onChange((c) => applyShareReviewIntent(c, intent, accounts));
  }, [externalJSON, campaign.id, accounts, accountsReady, onChange]);
  const loadReceipts = receiptRead.load;
  useEffect(() => {
    if (!hasPending) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadReceipts(true);
    };
    const timer = setInterval(refresh, 10_000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [hasPending, loadReceipts]);
  useLayoutEffect(() => {
    if (step !== 1 || !origins.current.size || reducedMotion()) return;
    root.current
      ?.querySelectorAll<HTMLElement>('[data-account-row]')
      .forEach((row) => {
        const from = origins.current.get(row.dataset.accountRow!),
          avatar = row.querySelector<HTMLElement>('.share-account-avatar');
        if (!from || !avatar) return;
        const to = avatar.getBoundingClientRect();
        avatar.animate(
          [
            {
              transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`,
            },
            { transform: 'none' },
          ],
          { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' },
        );
      });
    origins.current.clear();
  }, [step]);

  function updateDestination(
    id: string,
    update: (d: Destination, c: Campaign) => Destination,
    manualEdit = false,
  ) {
    if (manualEdit) edits.current.set(id, (edits.current.get(id) ?? 0) + 1);
    onChange((c) =>
      c.id === campaign.id
        ? {
            ...c,
            destinations: c.destinations.map((d) =>
              d.id === id ? update(d, c) : d,
            ),
          }
        : c,
    );
  }
  function goStep(next: number) {
    if (next === 1)
      root.current
        ?.querySelectorAll<HTMLElement>('[data-account-choice]')
        .forEach((el) => {
          const avatar = el.querySelector<HTMLElement>('.share-account-avatar');
          if (avatar)
            origins.current.set(
              el.dataset.accountChoice!,
              avatar.getBoundingClientRect(),
            );
        });
    // Straight to the step's own hash: the legacy #publish hop rendered Home for a frame.
    openStudioHash(
      studioNavigationHref(SHARE_STEPS[next], { eventId: campaign.id }),
    );
    setError('');
    // Each step starts at its top, whatever the previous step was scrolled to.
    requestAnimationFrame(() => {
      root.current?.scrollIntoView({ block: 'start' });
      heading.current?.focus({ preventScroll: true });
    });
  }
  async function generateCaption(
    snapshot: Campaign,
    id: string,
    regenerate = false,
  ) {
    const d = snapshot.destinations.find((row) => row.id === id),
      a = accounts.find((row) => row.id === d?.accountId);
    if (
      !d ||
      !a ||
      !supportsCaption(d.placement) ||
      sharePostType(d) === 'thumbnail' ||
      drafting.current.has(id) ||
      (!regenerate && !!d.caption) ||
      !(services.copywriting ?? services.ai)
    )
      return;
    const before = d.caption,
      basis = eventFingerprint(snapshot),
      scope = shareCaptionScope(snapshot, d),
      edit = edits.current.get(id) ?? 0;
    drafting.current.add(id);
    setGenerating([...drafting.current]);
    try {
      const result = await queue.run(
        JSON.stringify([
          'caption',
          snapshot.id,
          a.platform,
          sharePostType(d),
          basis,
          before,
        ]),
        () =>
          api<{ caption: string }>('/api/captions', {
            method: 'POST',
            body: JSON.stringify({
              ...captionSource(snapshot),
              designId: snapshot.id,
              campaignId: snapshot.campaignId,
              platform: a.platform,
              format: 'post',
              postType: sharePostType(d),
              tone: 'Warm & inviting',
              current:
                d.captionBasis === basis ? before.slice(0, 5000) : undefined,
              freshness: false,
            }),
          }),
      );
      onChange((c) =>
        applyShareCaption(
          c,
          {
            eventId: snapshot.id,
            destinationId: id,
            before,
            basis,
            scope,
            editVersion: edit,
          },
          result.caption,
          edits.current.get(id) ?? 0,
        ),
      );
    } catch (e) {
      if (mounted.current) toast.error(message(e));
    } finally {
      drafting.current.delete(id);
      if (mounted.current) setGenerating([...drafting.current]);
    }
  }
  async function inferCarousel(id: string) {
    if (
      !mounted.current ||
      inferred.current.has(id) ||
      !(services.copywriting ?? services.ai)
    )
      return;
    const scopeFor = (c: Campaign) =>
      shareCarouselInferenceScope(
        c,
        id,
        carouselAccounts.current.allAccounts,
        carouselAccounts.current.accountChoice,
      );
    const before = scopeFor(campaignRef.current);
    if (!before || before.canvasIds.length < 2) return;
    const request = { scope: before.key, obsolete: false };
    inferred.current.set(id, request);
    const isCurrent = (c: Campaign) =>
      mounted.current &&
      inferred.current.get(id) === request &&
      !request.obsolete &&
      scopeFor(c)?.key === request.scope;
    setInferring((rows) => [...rows, id]);
    try {
      const saved = await onSave();
      if (!isCurrent(saved) || !isCurrent(campaignRef.current)) return;
      const result = await queue.run(
        `carousel:${saved.id}:${saved.revision}:${before.accountId}`,
        () =>
          isCurrent(campaignRef.current)
            ? api<{ canvasIds: string[] }>('/api/social/carousel', {
                method: 'POST',
                body: JSON.stringify({
                  eventId: saved.id,
                  revision: saved.revision,
                  accountId: before.accountId,
                }),
              })
            : Promise.resolve({ canvasIds: [] }),
      );
      if (!isCurrent(campaignRef.current) || result.canvasIds?.length === 0)
        return;
      if (!validShareCarouselInference(result.canvasIds, before))
        throw Error(
          'Choose this carousel’s posters manually, or select Carousel again to retry.',
        );
      // useCampaign.change evaluates against its own current ref, which may be
      // newer than Share's last render. Only an accepted mutation starts captions.
      let applied: Campaign | undefined;
      onChange((c) => {
        if (!isCurrent(c)) return c;
        applied = {
          ...c,
          destinations: c.destinations.map((d) =>
            d.id === id ? { ...d, canvasIds: [...result.canvasIds] } : d,
          ),
        };
        return applied;
      });
      if (applied && mounted.current && inferred.current.get(id) === request) {
        campaignRef.current = applied;
        void generateCaption(applied, id);
      }
    } catch (e) {
      if (isCurrent(campaignRef.current)) toast.error(message(e));
    } finally {
      if (inferred.current.get(id) === request) {
        inferred.current.delete(id);
        if (mounted.current)
          setInferring((rows) => rows.filter((row) => row !== id));
      }
    }
  }
  function chooseAccount(a: SocialAccount) {
    const enabled = !selected.some((row) => row.id === a.id);
    const next = setShareAccount(campaignRef.current, a, enabled);
    campaignRef.current = next;
    onChange((c) =>
      c.id === next.id
        ? setShareAccount(
            c,
            a,
            enabled,
            next.destinations.find(
              (d) => d.accountId === a.id && d.enabled !== false,
            )?.id,
          )
        : c,
    );
    if (enabled)
      for (const d of next.destinations.filter(
        (row) => row.accountId === a.id && row.enabled !== false,
      ))
        void generateCaption(next, d.id);
  }
  function chooseType(a: SocialAccount, postType: SharePostType) {
    const enabled = !destinations.some(
      (d) => d.accountId === a.id && sharePostType(d) === postType,
    );
    const next = setShareType(campaignRef.current, a, postType, enabled);
    campaignRef.current = next;
    const d = next.destinations.find(
      (row) => row.accountId === a.id && sharePostType(row) === postType,
    );
    onChange((c) =>
      c.id === next.id ? setShareType(c, a, postType, enabled, d?.id) : c,
    );
    if (enabled && d) {
      if (postType === 'carousel' && !d.canvasIds?.length)
        void inferCarousel(d.id);
      else void generateCaption(next, d.id);
    }
  }
  function continueFromAccounts() {
    if (typeStep) return goStep(1);
    for (const a of selected)
      if (!destinations.some((d) => d.accountId === a.id))
        chooseType(a, shareTypesFor(a)[0]);
    goStep(2);
  }
  function choosePosters(ids: string[], groupId?: string) {
    if (!current) return;
    updateDestination(current.id, (d, c) => {
      const selection = shareSelection(
        c,
        d,
        groupId
          ? { mode: 'group', groupId }
          : { mode: 'custom', canvasIds: ids },
      );
      return {
        ...d,
        canvasIds: selection.canvasIds,
        options: {
          ...d.options,
          carouselGroupId: selection.groupId,
          contentPreviewConfirmed: false,
        },
      };
    });
  }
  async function downloadCurrent() {
    if (!first) {
      onExport();
      return;
    }
    try {
      download(
        type === 'thumbnail'
          ? await socialPosterBlob(first, { width: 1280, height: 720 })
          : await exportPng(first.document, first.format),
        `${first.name || 'Poster'}.${type === 'thumbnail' ? 'jpg' : 'png'}`,
      );
    } catch (e) {
      toast.error(message(e));
    }
  }
  function updateReceipt(delivery: SocialDelivery) {
    setReceiptUpdates((rows) => [
      ...rows.filter((row) => row.id !== delivery.id),
      delivery,
    ]);
    // This native receipt already updates the mounted view; retain its polling cadence.
    cache.invalidatePrefix('/api/publish', false);
  }
  function persistPending(value: PublishRequest | null) {
    // Fail before accepting a new send if reload-safe storage is unavailable.
    if (value) {
      const raw = sessionStorage.getItem(pendingKey);
      if (
        raw &&
        JSON.stringify(publishRequestSchema.parse(JSON.parse(raw))) !==
          JSON.stringify(value)
      )
        throw Error('Resolve this Event’s saved publishing request first.');
      sessionStorage.setItem(pendingKey, JSON.stringify(value));
    } else sessionStorage.removeItem(pendingKey);
    cache.rememberState(pendingKey, value);
    setPending(value);
  }
  function flyAvatar(receipt: SocialDelivery) {
    if (receipt.account.id !== account?.id || reducedMotion()) return;
    const source = root.current?.querySelector<HTMLElement>(
      '.share-review-account .share-account-avatar',
    );
    if (!source) return;
    const rect = source.getBoundingClientRect(),
      clone = source.cloneNode(true) as HTMLElement;
    Object.assign(clone.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      zIndex: '100',
      pointerEvents: 'none',
    });
    clone.setAttribute('aria-hidden', 'true');
    document.body.appendChild(clone);
    requestAnimationFrame(() => {
      const receiptAvatar = root.current?.querySelector<HTMLElement>(
        `[data-delivery-id="${receipt.id}"] .share-account-avatar`,
      );
      const destination = receiptAvatar?.getClientRects().length
        ? receiptAvatar
        : root.current?.querySelector<HTMLElement>('.share-posts-link');
      if (!destination) {
        clone.remove();
        return;
      }
      const to = destination.getBoundingClientRect();
      const animation = clone.animate(
        [
          { transform: 'none', opacity: 1 },
          {
            transform: `translate(${to.left - rect.left}px, ${to.top - rect.top}px) scale(${Math.min(1, to.height / rect.height)})`,
            opacity: 0.5,
          },
        ],
        { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' },
      );
      animation.onfinish = () => clone.remove();
      animation.oncancel = () => clone.remove();
    });
  }
  function fadeAcceptedContent() {
    const content = root.current?.querySelector<HTMLElement>(
      '.share-review-content',
    );
    if (!content || reducedMotion()) return;
    const rect = content.getBoundingClientRect(),
      clone = content.cloneNode(true) as HTMLElement;
    const layout = window.getComputedStyle(content);
    clone.setAttribute('aria-hidden', 'true');
    clone.inert = true;
    clone
      .querySelectorAll('[id]')
      .forEach((element) => element.removeAttribute('id'));
    Object.assign(clone.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      zIndex: '90',
      pointerEvents: 'none',
      animation: 'none',
      background: 'var(--background)',
      // The fading copy leaves the page's container and must keep its layout.
      containerType: 'inline-size',
      gridTemplateColumns: layout.gridTemplateColumns,
      gap: layout.gap,
      fontFamily: layout.fontFamily,
    });
    document.body.appendChild(clone);
    const animation = clone.animate(
      [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-6px)' }],
      { duration: 180, easing: 'ease-out', fill: 'forwards' },
    );
    animation.onfinish = () => clone.remove();
    animation.oncancel = () => clone.remove();
  }
  async function submit(
    at: string | null = null,
    zone?: string,
    recovered?: PublishRequest,
  ) {
    if (sending.current || (!recovered && !ready)) return;
    sending.current = true;
    setBusy(true);
    setError('');
    let request = recovered;
    let accepted = false;
    try {
      if (!request) {
        if (!current || !target) throw Error('Choose a post to review.');
        // Saving can yield to a different poster, event, account choice or
        // unmount. Compare the whole reviewed source before creating intent.
        const submissionScope = (value: Campaign) => {
          const latest = carouselAccounts.current;
          const eligible = resolvedShareAccounts(
            value,
            latest.allAccounts,
            latest.accountChoice,
          );
          const destination = reviewDestinations(value, eligible).find(
            (d) => d.id === current.id,
          );
          const selectedAccount = eligible.find(
            (a) => a.id === destination?.accountId,
          );
          if (
            !destination ||
            !selectedAccount ||
            selectedAccount.status !== 'active' ||
            selectedAccount.unavailable
          )
            return null;
          return JSON.stringify({
            intent: reviewIntentFor(value, destination),
            event: eventFingerprint(value),
            posters: (destination.canvasIds ?? []).map((id) =>
              canvasesFor(value).find((canvas) => canvas.id === id),
            ),
            account: selectedAccount,
          });
        };
        const snapshot = submissionScope(campaignRef.current);
        const saved = await onSave();
        if (
          !mounted.current ||
          !snapshot ||
          submissionScope(saved) !== snapshot ||
          submissionScope(campaignRef.current) !== snapshot
        )
          throw Error('This draft changed while saving. Review it once more.');
        request = publishRequestSchema.parse({
          requestId: crypto.randomUUID(),
          designId: saved.id,
          sourceRevision: saved.revision,
          targets: [target],
          schedules: [
            {
              id: crypto.randomUUID(),
              label: `${SHARE_TYPE_NAMES[type]}${zone ? ` · ${zone}` : ''}`,
              at,
            },
          ],
        });
        persistPending(request);
      }
      const result = await api<SocialBatch>('/api/publish', {
        method: 'POST',
        body: JSON.stringify(request),
      });
      if (result.requestId !== request.requestId || !result.deliveries.length)
        throw Error(
          'The receipt is not confirmed yet. Check the saved request.',
        );
      accepted = true;
      rememberOperations((rows) => [
        ...rows.filter((row) => row.requestId !== result.requestId),
        {
          requestId: result.requestId,
          deliveryIds: result.deliveries.map((delivery) => delivery.id),
        },
      ]);
      if (!recovered) fadeAcceptedContent();
      flyAvatar(result.deliveries[0]);
      setReceiptUpdates((rows) => [
        ...rows.filter((d) => !result.deliveries.some((r) => r.id === d.id)),
        ...result.deliveries,
      ]);
      const acceptedIds = new Set(request.targets.map((t) => t.id));
      // Only retire the accepted snapshot; edits made during response recovery stay drafts.
      onChange((c) => retireAcceptedShareDraft(c, request!));
      setReviewId(destinations.find((d) => !acceptedIds.has(d.id))?.id ?? '');
      // Keep the recovery key until the accepted draft has been saved too.
      await onSave();
      persistPending(null);
      setSchedule(false);
      onActivityCreated();
      cache.invalidatePrefix('/api/publish');
      void receiptRead.load(true);
    } catch (e) {
      // Only explicit validation/auth rejections are safe to release. Network/5xx
      // and canonical conflicts retain the exact bytes for idempotent replay.
      const status = (e as { status?: number }).status;
      if (
        !accepted &&
        !recovered &&
        request &&
        status &&
        [400, 401, 403, 404, 409, 413, 422, 429].includes(status)
      )
        persistPending(null);
      if (mounted.current) setError(message(e));
      return message(e);
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function removeCurrent() {
    if (!current || busy || pending) return;
    updateDestination(current.id, (d) => ({ ...d, enabled: false }));
    setReviewId(destinations.find((d) => d.id !== current.id)?.id ?? '');
  }
  const index = current ? destinations.indexOf(current) : 0;
  const allTyped =
    selected.length > 0 &&
    selected.every((a) => destinations.some((d) => d.accountId === a.id));
  // With one post type for every chosen account, the type step has no choice in it.
  const typeStep = !selected.every((a) => shareTypesFor(a).length === 1);
  const nativeOptions =
    target && account && current && type !== 'thumbnail' ? (
      <SharePostOptions
        key={current.id}
        account={account}
        options={current.options ?? {}}
        target={target}
        disabled={busy}
        onValidityChange={onOptionsValidity}
        onChange={(patch) =>
          updateDestination(current.id, (d) => ({
            ...d,
            options: { ...d.options, ...patch },
          }))
        }
      />
    ) : null;
  const options =
    nativeOptions &&
    account?.platform === 'instagram' &&
    account.provider === 'zernio' ? (
      <ShareOptionsDisclosure
        key={current?.id}
        invalid={invalidOptionsId === current?.id}
      >
        {nativeOptions}
      </ShareOptionsDisclosure>
    ) : (
      nativeOptions
    );
  const finished = accountsReady && step === 2 && !current;
  const sharePoster = eventPosterCanvas(campaign);
  const audioTab =
    account?.platform === 'tiktok' && account.provider === 'zernio';
  // The post is one card in the order it will appear: the caption edited in place, its link, the
  // poster with its own actions on the corner, then the caption's tools and count as the footer.
  const captionField = current && account && (
    <div className="share-caption-field">
      <Textarea
        aria-label={`${account.name} ${SHARE_TYPE_NAMES[type].toLowerCase()} caption`}
        value={current.caption}
        disabled={busy}
        placeholder={
          draftingCurrent
            ? 'Writing a caption…'
            : 'Write your caption'
        }
        onChange={(event) =>
          updateDestination(
            current.id,
            (d, c) => ({
              ...d,
              caption: event.target.value,
              captionBasis:
                d.captionBasis || eventFingerprint(c),
              options: {
                ...d.options,
                captionScope:
                  d.options?.captionScope ||
                  shareCaptionScope(c, d),
              },
            }),
            true,
          )
        }
      />
    </div>
  );
  const captionTools = current && account && (
    <div className="share-caption-tools">
      {(services.copywriting ?? services.ai) && (
        <Button
          variant="ghost"
          size="sm"
          aria-label={current.caption ? 'Rewrite caption' : 'Write caption'}
          disabled={busy || draftingCurrent}
          onClick={() =>
            void generateCaption(
              campaignRef.current,
              current.id,
              true,
            )
          }
        >
          {draftingCurrent && <LoaderCircle className="share-spin" size={16} aria-hidden="true" />}
          {current.caption ? 'Rewrite' : 'Write'}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        aria-label="Copy caption"
        disabled={!current.caption}
        onClick={() =>
          void navigator.clipboard
            .writeText(current.caption)
            .then(
              () => toast('Caption copied'),
              () => toast.error('Could not copy caption'),
            )
        }
      >
        Copy
      </Button>
      <span>
        {captionLength(
          reviewPostText(current.caption, target?.link),
          account.platform,
        )}{' '}
        /{' '}
        {captionLimit(account.platform, current.placement)}
      </span>
    </div>
  );
  const captionNotes = current && account && (
    <>
      {stale && (
        <div className="share-caption-stale">
          <span>
            The event or poster selection changed. Review this
            caption.
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() =>
              updateDestination(current.id, (d, c) => ({
                ...d,
                captionBasis: eventFingerprint(c),
                options: {
                  ...d.options,
                  captionScope: shareCaptionScope(c, d),
                },
              }))
            }
          >
            Mark reviewed
          </Button>
        </div>
      )}
      {target?.link ? (
        <p
          className="share-post-link"
          title="This post gets its own link, so you can see who it brings"
        >
          <Link2 size={14} aria-hidden />
          <span>
            {target.link.replace(/^https?:\/\//, '')}?via=…
          </span>
        </p>
      ) : (
        pageLink &&
        linkLimit && (
          <p className="share-post-link">{linkLimit}</p>
        )
      )}
    </>
  );
  // Skip, Schedule and Share share one 48px row: Skip is quiet text, Schedule an icon and Share the
  // only filled button, taking the rest of the row. Why Share is unavailable sits just above it.
  const reviewActions = account && (
    <div className="share-review-footer">
      {type !== 'thumbnail' && first && issues.length > 0 && !media.preparing && (
        <p className="share-review-validation" aria-live="polite">
          {issues[0]}
        </p>
      )}
      <div className="share-review-actions">
        <Button
          variant="ghost"
          className="share-skip"
          aria-label="Remove this account and post type"
          disabled={busy || !!pending}
          onClick={removeCurrent}
        >
          Skip
        </Button>
        {type !== 'thumbnail' && (
          <TipButton
            variant="ghost"
            size="icon"
            className="share-schedule"
            tip="Schedule"
            disabled={!ready}
            onClick={() => {
              setError('');
              setSchedule(true);
            }}
            aria-label="Schedule this post"
          >
            <Clock3 size={20} aria-hidden="true" />
          </TipButton>
        )}
        <TipButton
          className="share-publish"
          data-prefetch-read={type === 'thumbnail' ? undefined : invitationsUrl}
          disabled={type === 'thumbnail' ? !first : !ready}
          aria-label={
            type === 'thumbnail'
              ? 'Download thumbnail'
              : busy
                ? 'Accepting post'
                : account.platform === 'whatsapp'
                  ? 'Send message'
                  : 'Share this post'
          }
          tip={
            type === 'thumbnail'
              ? 'Download thumbnail'
              : account.platform === 'whatsapp'
                ? 'Send message'
                : 'Share this post'
          }
          onClick={() =>
            type === 'thumbnail' ? void downloadCurrent() : void submit()
          }
        >
          {busy ? (
            <LoaderCircle className="share-spin" size={16} />
          ) : (
            type === 'thumbnail' && <Download size={16} />
          )}
          {type === 'thumbnail'
            ? 'Download'
            : account.platform === 'whatsapp'
              ? 'Send'
              : 'Share'}
        </TipButton>
      </div>
    </div>
  );
  return (
    <div
      className="share-review-page"
      data-step={step}
      data-finished={finished || undefined}
      ref={root}
    >
      <header className="share-review-toolbar ds-screen-head">
        <TipButton
          variant="ghost"
          size="icon"
          className="share-review-back"
          aria-label={step && !finished ? 'Back' : 'Back to event'}
          tip={step && !finished ? 'Back' : 'Back to event'}
          disabled={busy}
          onClick={() =>
            step && !finished
              ? goStep(step === 2 && !typeStep ? 0 : step - 1)
              : onBack()
          }
        >
          <ChevronLeft size={20} />
        </TipButton>
        <h1 className="ds-screen-title">Share</h1>
        {/* Once the event has a post, Posts stays at this place through every step. */}
        {(hasActivity || receipts.length > 0) && (
          <a
            className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'share-posts-link' })}
            data-slot="button"
            data-variant="ghost"
            href={postsHref}
            data-prefetch-href={postsHref}
          >
            Posts
          </a>
        )}
        {services.socialSandbox && (
          <span className="share-sandbox-badge">Sandbox</span>
        )}
      </header>
      <div className="share-review-stage">
        {(step === 1 || (finished && sent > 0)) && sharePoster && (
          <div className="share-stage-poster" aria-hidden="true">
            <Poster
              document={sharePoster.document}
              format={sharePoster.format}
            />
          </div>
        )}
        <div
          className={`share-review-heading${step === 2 && current ? ' sr-only' : ''}`}
        >
          <h2 ref={heading} tabIndex={-1}>
            {step === 0
              ? 'Where should this go?'
              : step === 1
                ? 'What should each post be?'
                : current
                  ? `Review ${SHARE_TYPE_NAMES[type].toLowerCase()}`
                  : accountsReady
                    ? result.title
                    : 'Review post'}
          </h2>
        </div>
        {error && (
          <p role="alert" className="share-error">
            {error}
          </p>
        )}
        {pending && (
          <div className="share-pending-notice">
            <span>
              Your last request is saved. Check its receipt before sending
              another post.
            </span>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void submit(null, undefined, pending)}
            >
              {busy ? 'Checking…' : 'Check saved request'}
            </Button>
          </div>
        )}
        {!accountsReady && accountChoice.status !== 'error' && (
          <LoadingIndicator label="Loading account choices" />
        )}
        {accountChoice.error && (
          <div className="share-pending-notice" role="alert">
            <span>
              {accountsReady
                ? 'Account choices could not refresh. Your saved choices are still available.'
                : 'Account choices could not load.'}
            </span>
            <Button
              variant="outline"
              onClick={() => void onRetryAccountChoice()}
            >
              Retry account choices
            </Button>
          </div>
        )}
        {accountsReady && step === 0 && (
          <section
            className="share-accounts-step"
            aria-label="Sharing platforms and accounts"
          >
            <div className="share-accounts-scroll">
              <div className="share-accounts-row">
                {accounts.map((a) => {
                  const active = selected.some((s) => s.id === a.id),
                    unavailable =
                      a.status !== 'active' ||
                      !!a.unavailable ||
                      (!!a.expiresAt &&
                        !(Date.parse(a.expiresAt) > accountCheckTime));
                  return (
                    <Tooltip key={a.id}>
                      <TooltipTrigger
                        data-slot="button"
                        render={
                          <Button
                            variant="ghost"
                            size="icon"
                            className="share-account-choice ds-choice"
                            data-shape="circle"
                            data-account-choice={a.id}
                            aria-label={`${unavailable ? 'Reconnect' : 'Select'} ${PLATFORM_NAMES[a.platform]} account ${a.name}`}
                            aria-pressed={unavailable ? undefined : active}
                            onPointerDown={(event) => {
                              accountPointer.current = event.pointerType;
                            }}
                            onKeyDown={() => {
                              accountPointer.current = '';
                            }}
                            onClick={(event) => {
                              const touch = ['touch', 'pen'].includes(
                                accountPointer.current,
                              );
                              accountPointer.current = '';
                              if (
                                touch &&
                                accounts.filter(
                                  (choice) => choice.platform === a.platform,
                                ).length > 1
                              ) {
                                identityTrigger.current = event.currentTarget;
                                setIdentityAccountId(a.id);
                              } else if (unavailable) {
                                openConnection(
                                  event.currentTarget,
                                  a.platform,
                                  a,
                                );
                              } else chooseAccount(a);
                            }}
                          />
                        }
                      >
                        <ShareAccountAvatar account={a} platformOnly />
                        <span className="ds-choice-check" aria-hidden="true">
                          <Check />
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>
                        {`${a.name}${a.username ? ` · ${a.username}` : ''} · ${PLATFORM_NAMES[a.platform]}${unavailable ? ' · Reconnect account' : ''}`}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
                {connectionChoices.map(({ platform, hasConnectedAccount }) => (
                  <TipButton
                    key={platform}
                    variant="ghost"
                    size="icon"
                    className="share-account-choice"
                    data-connect-platform={platform}
                    aria-label={`${hasConnectedAccount ? 'Choose' : 'Connect'} ${PLATFORM_NAMES[platform]} account`}
                    tip={`${PLATFORM_NAMES[platform]} · ${hasConnectedAccount ? 'Choose accounts in Event details' : 'Connect account'}`}
                    onClick={(event) =>
                      hasConnectedAccount
                        ? onDetails()
                        : openConnection(event.currentTarget, platform)
                    }
                  >
                    <span className="share-platform-avatar" aria-hidden="true">
                      <SocialPlatformIcon platform={platform} />
                    </span>
                  </TipButton>
                ))}
              </div>
            </div>
            <div className="share-step-footer">
              <Button
                disabled={!selected.length || busy || !!pending}
                onClick={continueFromAccounts}
              >
                Continue
              </Button>
              {selected.length > 0 && (busy || !!pending) && (
                <output className="share-step-reason">
                  {pending ? 'Sending your last post first' : 'Saving your choice'}
                </output>
              )}
            </div>
          </section>
        )}
        {accountsReady && step === 1 && (
          <section className="share-types-step" aria-label="Post types">
            <div className="share-type-rows">
              {selected.map((a) => (
                <div
                  className="share-type-row"
                  data-account-row={a.id}
                  key={a.id}
                >
                  <ShareAccountIdentity
                    className="share-type-account"
                    account={a}
                  />
                  <span className="share-type-name">
                    <strong>{a.name}</strong>
                    <small>{PLATFORM_NAMES[a.platform]}</small>
                  </span>
                  <div className="share-type-choices">
                    {shareTypesFor(a).map((postType) => (
                      <Button
                        key={postType}
                        variant="outline"
                        size="sm"
                        aria-label={`${SHARE_TYPE_NAMES[postType]} for ${a.name}`}
                        aria-pressed={destinations.some(
                          (d) =>
                            d.accountId === a.id &&
                            sharePostType(d) === postType,
                        )}
                        onClick={() => chooseType(a, postType)}
                      >
                        {SHARE_TYPE_NAMES[postType]}
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="share-step-footer">
              <Button disabled={!allTyped || !!pending} onClick={() => goStep(2)}>
                Continue
              </Button>
            </div>
          </section>
        )}
        {accountsReady && step === 2 && current && account && target && (
          <section className="share-current-review" aria-label="Current post">
            {/* The pager stays outside the keyed card so paging keeps its focus. */}
            <div className="share-review-head">
              <ShareAccountIdentity
                className="share-review-account"
                account={account}
              />
              <div className="share-review-who">
                <p className="share-review-name">{account.name}</p>
                <p className="share-review-type">
                  {PLATFORM_NAMES[account.platform].replace(/ \(.+\)$/, '')} ·{' '}
                  {SHARE_TYPE_NAMES[type]}
                </p>
              </div>
              {destinations.length > 1 && (
                <div className="share-review-sequence">
                  <TipButton
                    variant="ghost"
                    size="icon"
                    aria-label="Previous draft"
                    tip="Previous draft"
                    disabled={busy || index === 0}
                    onClick={() => setReviewId(destinations[index - 1].id)}
                  >
                    <ChevronLeft size={17} />
                  </TipButton>
                  <span aria-live="polite">
                    {index + 1} of {destinations.length}
                  </span>
                  <TipButton
                    variant="ghost"
                    size="icon"
                    aria-label="Next draft"
                    tip="Next draft"
                    disabled={busy || index === destinations.length - 1}
                    onClick={() => setReviewId(destinations[index + 1].id)}
                  >
                    <ChevronRight size={17} />
                  </TipButton>
                </div>
              )}
            </div>
            {/* Where it goes and how (WhatsApp's recipient, Instagram's Post options) come before
                the post, so they stay in view above the pinned actions. */}
            {options}
            <div
              className="share-review-card share-review-content"
              key={`post:${current.id}`}
            >
              {captionVisible && !audioTab ? (
                <>
                  {captionField}
                  {captionNotes}
                </>
              ) : captionVisible ? (
                <Tabs className="share-caption-tabs" defaultValue="caption">
                  <TabsList>
                    <TabsTrigger value="caption">Caption</TabsTrigger>
                    <TabsTrigger value="audio">Audio</TabsTrigger>
                  </TabsList>
                  <TabsContent value="caption">
                    {captionField}
                    {captionNotes}
                  </TabsContent>
                  <TabsContent value="audio">
                    <ShareAudioPicker
                      account={account}
                      options={current.options ?? {}}
                      disabled={busy}
                      onChange={(patch) =>
                        updateDestination(current.id, (d) => ({
                          ...d,
                          options: {
                            ...d.options,
                            ...patch,
                            contentPreviewConfirmed: false,
                          },
                        }))
                      }
                    />
                  </TabsContent>
                </Tabs>
              ) : type === 'thumbnail' ? (
                <p className="share-muted share-review-note">
                  Download a 1280 × 720 thumbnail for YouTube.
                </p>
              ) : null}
              <div
                className="share-review-poster"
                style={
                  {
                    '--poster-ratio': first
                      ? dimensions(first.document, first.format).width /
                        dimensions(first.document, first.format).height
                      : type === 'story'
                        ? 9 / 16
                        : type === 'thumbnail'
                          ? 16 / 9
                          : 4 / 5,
                  } as CSSProperties
                }
              >
                {first ? (
                  <SharePreview
                    media={target.media}
                    fallback={
                      <Poster
                        document={first.document}
                        format={first.format}
                      />
                    }
                  />
                ) : (
                  <div className="share-missing-poster">
                    {inferring.includes(current.id) ? (
                      <>
                        <LoaderCircle className="share-spin" size={22} />
                        <p>Choosing a coherent carousel…</p>
                      </>
                    ) : (
                      <>
                        <p>
                          {type === 'carousel'
                            ? 'Choose the posters for this carousel.'
                            : 'Choose a poster in a supported size.'}
                        </p>
                        <Button
                          variant="outline"
                          onClick={() => setPicker(true)}
                        >
                          Choose poster
                        </Button>
                        {type !== 'carousel' && posters.length > 0 && (
                          <Button
                            variant="outline"
                            disabled={generatingDesign}
                            onClick={() =>
                              onGenerateFormat(
                                type === 'story'
                                  ? 'story'
                                  : type === 'thumbnail'
                                    ? 'landscape'
                                    : 'portrait',
                                posters.at(-1)!.id,
                                current.id,
                              )
                            }
                          >
                            <Plus size={16} />
                            New size
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                )}
                {/* The poster's own actions sit on its top-right corner, on a scrim. */}
                <div className="share-poster-actions">
                  {first && (
                    <TipButton
                      variant="ghost"
                      size="icon"
                      aria-label={`Replace ${type === 'carousel' ? 'posters' : 'poster'}`}
                      tip={`Replace ${type === 'carousel' ? 'posters' : 'poster'}`}
                      disabled={busy}
                      onClick={() => setPicker(true)}
                    >
                      <ArrowLeftRight size={16} />
                    </TipButton>
                  )}
                  {type === 'carousel' && (
                    <TipButton
                      variant="ghost"
                      size="icon"
                      aria-label="Carousel groups"
                      tip="Carousel groups"
                      onClick={manageGroups}
                    >
                      <Layers size={16} />
                    </TipButton>
                  )}
                  {first && (
                    <TipButton
                      variant="ghost"
                      size="icon"
                      aria-label="Download poster"
                      tip="Download poster"
                      onClick={() => void downloadCurrent()}
                    >
                      <Download size={16} />
                    </TipButton>
                  )}
                </div>
              </div>
              {media.preparing && first && (
                <output className="share-local-loading share-review-media">
                  <LoaderCircle className="share-spin" size={15} />
                  <span>Preparing image…</span>
                </output>
              )}
              {media.error && (
                <p role="alert" className="share-error share-review-media">
                  {media.error}
                  <Button variant="ghost" onClick={media.retry}>
                    Retry image
                  </Button>
                </p>
              )}
              {captionVisible && captionTools}
            </div>
            {actionSlot ? createPortal(reviewActions, actionSlot) : reviewActions}
          </section>
        )}
        {accountsReady && step === 2 && !current && (
          <div className="share-review-complete">
            {sent > 0 && (
              <>
                <p
                  className="share-result-status"
                  data-failed={outcome.failed > 0 || undefined}
                  data-live={
                    (sent > 0 && outcome.confirmed === sent) || undefined
                  }
                  data-repeats={result.repeats || undefined}
                  aria-live="polite"
                >
                  {result.status}
                </p>
                <ShareReceipts
                  deliveries={reviewReceipts}
                  onUpdate={updateReceipt}
                />
              </>
            )}
            <div className="share-result-actions">
              {sent > 0 ? (
                <>
                  <Button
                    variant={!invitations.data || canInvite || pageLink ? 'outline' : 'default'}
                    disabled={busy || !!pending}
                    onClick={() => {
                      rememberOperations(() => []);
                      onBack();
                    }}
                  >
                    Done
                  </Button>
                  {!invitations.data ? null : canInvite ? (
                    <Button
                      disabled={busy || !!pending}
                      onClick={() => {
                        rememberOperations(() => []);
                        window.location.hash =
                          '#event/' + campaign.id + '/invite';
                      }}
                    >
                      Invite guests
                    </Button>
                  ) : (
                    pageLink && (
                      <Button onClick={pageCopy.copy}>
                        {pageCopy.copied ? <Check size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
                        {pageCopy.label}
                      </Button>
                    )
                  )}
                </>
              ) : (
                <Button
                  variant="outline"
                  disabled={busy || !!pending}
                  onClick={() => {
                    rememberOperations(() => []);
                    goStep(0);
                  }}
                >
                  Choose accounts
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      {current && (
        <SharePosterDialog
          campaign={campaign}
          open={picker}
          onOpenChange={setPicker}
          selected={current.canvasIds ?? []}
          multiple={type === 'carousel'}
          maximum={account?.platform === 'instagram' ? 10 : 12}
          groupId={current.options?.carouselGroupId}
          onChange={choosePosters}
          onManageGroups={manageGroups}
        />
      )}
      <Dialog
        open={!!identityAccount}
        onOpenChange={(open) => {
          if (!open) setIdentityAccountId('');
        }}
      >
        <DialogContent finalFocus={identityTrigger}>
          <DialogHeader>
            <DialogTitle>
              {identityAccount?.name ?? 'Sharing account'}
            </DialogTitle>
          </DialogHeader>
          {identityAccount && (
            <>
              <p className={feedback.identity}>
                {PLATFORM_NAMES[identityAccount.platform]}
                {identityAccount.username
                  ? ` · ${identityAccount.username}`
                  : ''}
                {identityAccount.connectionName &&
                identityAccount.connectionName !== identityAccount.name
                  ? ` · ${identityAccount.connectionName}`
                  : ''}
                {identityUnavailable ? ' · Reconnection required' : ''}
              </p>
              <div className={feedback.identityActions}>
                <Button
                  variant="outline"
                  onClick={() => setIdentityAccountId('')}
                >
                  Cancel
                </Button>
                <Button
                  disabled={busy || !!pending}
                  onClick={() => {
                    if (identityUnavailable) {
                      if (identityTrigger.current)
                        openConnection(
                          identityTrigger.current,
                          identityAccount.platform,
                          identityAccount,
                        );
                    } else chooseAccount(identityAccount);
                    setIdentityAccountId('');
                  }}
                >
                  {identityUnavailable
                    ? 'Reconnect account'
                    : identitySelected
                      ? 'Remove selection'
                      : 'Select account'}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <CarouselGroupsDialog
        campaign={campaign}
        open={groupsOpen}
        onOpenChange={setGroupsOpen}
        onChange={onChange}
        onSave={onSave}
      />
      <ShareScheduleDialog
        open={schedule}
        onOpenChange={setSchedule}
        busy={busy}
        pending={!!pending}
        reviewKey={JSON.stringify([intentJSON, target])}
        onConfirm={(at, zone) => submit(at, zone)}
      />
      <ConnectionDialog
        open={connect}
        onOpenChange={setConnect}
        services={services}
        onRefresh={onRefreshAccounts}
        beforeConnect={onSave}
        reconnect={reconnect}
        initialPlatform={connectPlatform}
        finalFocus={connectionTrigger}
        returnTo={shareConnectReturnTo(campaign.id)}
      />
    </div>
  );
}
