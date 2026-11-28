import type { Campaign, Destination } from './document.ts';
import {
  studioToolSchemas,
  type StudioCommand,
  type StudioToolResult,
} from './studio-tools.ts';
import {
  requireShareAccountChoice,
  resolvedShareAccounts,
  type ShareAccountChoice,
} from './share-account-choice.ts';
import {
  prepareShareDestinations,
  shareDestinationSubset,
  shareSelection,
  type ShareMediaSelection,
  type SharePreparationIntent,
} from './share-preparation.ts';
import type { ReadCache } from './read-cache.ts';
import { api } from './client.ts';
import { eventPagePath, postLinkLimit } from './social-post-links.ts';
import type { EventRegistration } from './event-operations.ts';
import { canvasesFor } from './canvases.ts';
import { captionSource, eventFingerprint } from './event-content.ts';
import {
  canvasFingerprint,
  socialPosterBlob,
  uploadSocialMedia,
} from './social-client.ts';
import { canonicalJson } from './social-state.ts';
import {
  PLATFORM_NAMES,
  publishRequestSchema,
  scheduleIssues,
  socialOptionsSchema,
  socialPreviewBasis,
  supportsCaption,
  targetIssues,
  type PublishRequest,
  type PublishTarget,
  type SocialAccount,
  type SocialBatch,
  type SocialDelivery,
  type SocialMedia,
} from './social-contract.ts';
import {
  applyShareCaption,
  manualShareGroups,
  retireAcceptedShareDraft,
  reviewDestinations,
  reviewIntentFor,
  shareCaptionScope,
  shareOptionsFor,
  sharePostType,
  shareTypesFor,
  ShareWorkQueue,
  SHARE_TYPE_NAMES,
} from './share-review.ts';
import { shareReviewFrame } from './share-media.ts';
import {
  createStudioShareReview,
  studioReviewEvidenceMatches,
  withStudioNativeReview,
  type StudioAgentExecution,
  type StudioShareReview,
  type StudioShareReviewDestination,
} from './studio-native-review.ts';

export type ShareAgentPrepareFields = Extract<
  StudioCommand,
  { tool: 'prepare_share' }
>['args'];
export type ShareAgentDestinationInput = NonNullable<
  ShareAgentPrepareFields['destinations']
>[number];
export type ShareAgentServices = {
  publishing: boolean;
  socialSandbox?: boolean;
  ai?: boolean;
  copywriting?: boolean;
};
export type ShareAgentContext = {
  getCampaign: () => Campaign;
  change: (update: (campaign: Campaign) => Campaign) => void;
  save: () => Promise<Campaign>;
  getAccounts: () => SocialAccount[];
  getAccountChoice: () => ShareAccountChoice;
  services: ShareAgentServices | (() => ShareAgentServices);
  cache?: ReadCache;
  request?: typeof api;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  onReceipts?: (receipts: SocialDelivery[]) => void;
  /** Optional native transport injection, also used by offline tests. */
  prepareMedia?: (
    campaign: Campaign,
    destination: Destination,
    account: SocialAccount,
    signal: AbortSignal,
  ) => Promise<SocialMedia[]>;
};
type Execution = StudioAgentExecution;
type ShareCommand = Extract<
  StudioCommand,
  { tool: 'prepare_share' | 'submit_share' }
>;
type Reviewed = {
  key: string;
  binding: string;
  summary: string;
  request?: PublishRequest;
  receipt?: SocialDelivery;
  action?: 'retry' | 'cancel';
  review: StudioShareReview;
};
type Preflight = {
  valid: true;
  destinations?: {
    id: string;
    name: string;
    destination?: { id: string; name: string };
  }[];
};
const agentOptionsSchema = socialOptionsSchema.pick({
  conversationId: true,
  recipientName: true,
  destinationId: true,
  altText: true,
  title: true,
  collaborators: true,
  userTags: true,
  privacy: true,
  commercialContentType: true,
  allowComment: true,
  autoAddMusic: true,
  musicSoundId: true,
  musicCountry: true,
});
const failure = (summary: string): StudioToolResult => ({
  status: 'unavailable',
  summary,
});

function withoutPreviewConsent(target: PublishTarget): PublishTarget {
  const {
    contentPreviewConfirmed: _preview,
    expressConsentGiven: _consent,
    previewBasis: _basis,
    ...options
  } = target.options;
  return { ...target, options };
}

function reviewDestination(
  target: Pick<
    PublishTarget,
    'id' | 'format' | 'caption' | 'media' | 'options'
  > & { link?: string | null },
  account: SocialAccount,
  timing: StudioShareReviewDestination['timing'],
  destination?: { id: string; name: string },
): StudioShareReviewDestination {
  const o = target.options;
  const details: StudioShareReviewDestination['details'] = [];
  const add = (label: string, value: string | undefined) => {
    if (value !== undefined) details.push({ label, value });
  };
  // A receipt shows its exact link; a review shows the page its own code joins.
  if (target.link)
    add('Link', target.link.includes('?') ? target.link : `${target.link}?via=…`);
  add('Title', o.title);
  add('Alt text', o.altText);
  add('Privacy', o.privacy);
  add('Disclosure', o.commercialContentType);
  if (o.allowComment !== undefined)
    add('Comments', o.allowComment ? 'On' : 'Off');
  if (o.musicSoundId) add('Music', o.musicSoundId);
  else if (o.autoAddMusic) add('Music', 'TikTok automatic selection');
  add('Music country', o.musicCountry);
  if (o.collaborators?.length) add('Collaborators', o.collaborators.join(', '));
  if (o.userTags?.length)
    add(
      'Tags',
      o.userTags
        .map(
          (t) =>
            `@${t.username} on image ${t.mediaIndex + 1} at ${t.x * 100}% from left, ${t.y * 100}% from top`,
        )
        .join('; '),
    );
  const recipientId = destination?.id ?? o.conversationId ?? o.destinationId;
  return {
    id: target.id,
    account: {
      id: account.id,
      name: account.name,
      platform: account.platform,
      username: account.username,
      connectionName: account.connectionName,
    },
    postType:
      SHARE_TYPE_NAMES[
        o.postType ?? (target.format === 'story' ? 'story' : 'post')
      ],
    recipient: recipientId
      ? {
          id: recipientId,
          name: destination?.name ?? o.recipientName ?? recipientId,
          kind: o.conversationId ? 'conversation' : 'channel',
        }
      : null,
    caption: target.caption,
    timing,
    details,
    media: target.media,
  };
}

function receiptContent(receipt: SocialDelivery) {
  return canonicalJson({
    id: receipt.id,
    designId: receipt.designId,
    account: receipt.account,
    format: receipt.format,
    caption: receipt.caption,
    media: receipt.media,
    options: receipt.options,
    scheduledAt: receipt.scheduledAt,
    label: receipt.label,
  });
}

/** Native, browser-safe sharing operations. A factory belongs to one authenticated Studio session. */
export function createShareAgentAdapter(context: ShareAgentContext) {
  const services = () =>
    typeof context.services === 'function'
      ? context.services()
      : context.services;
  const request = context.request ?? api,
    work = new ShareWorkQueue();
  const operationKeys = new Map<string, string>();
  const receiptAttempts = new Map<
    string,
    { id: string; action: 'retry' | 'cancel' }
  >();
  const reviews = new Map<string, Reviewed>(),
    results = new Map<string, StudioToolResult>(),
    inFlight = new Map<string, Promise<StudioToolResult>>();
  const mediaJobs = new Map<string, Promise<SocialMedia>>();
  let writing = false;
  const getStorage = () => {
    if (context.storage) return context.storage;
    try {
      return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
    } catch {
      return undefined;
    }
  };
  function scope(command: ShareCommand, signal: AbortSignal) {
    signal.throwIfAborted();
    const campaign = context.getCampaign();
    if (campaign.id !== command.eventId)
      throw Error('The Event changed. Review the intended Event again.');
    return campaign;
  }
  function keep<T>(map: Map<string, T>, key: string, value: T) {
    map.set(key, value);
    while (map.size > 24) map.delete(map.keys().next().value!);
    return value;
  }
  function readPending(eventId: string): PublishRequest | null {
    const key = `irsal-send:${eventId}`,
      memory = context.cache?.peekState<PublishRequest>(key);
    const raw =
      memory ??
      (getStorage()?.getItem(key)
        ? JSON.parse(getStorage()!.getItem(key)!)
        : null);
    if (!raw) return null;
    const parsed = publishRequestSchema.safeParse(raw);
    if (!parsed.success || parsed.data.designId !== eventId)
      throw Error(
        'A saved publishing request needs recovery before another send.',
      );
    return parsed.data;
  }
  function savePending(value: PublishRequest | null, eventId: string) {
    const storage = getStorage(),
      key = `irsal-send:${eventId}`;
    if (!storage)
      throw Error(
        'Reload-safe request storage is unavailable. No publishing request was sent.',
      );
    if (value) {
      const previous = readPending(eventId);
      if (previous && canonicalJson(previous) !== canonicalJson(value))
        throw Error(
          'Resolve the Event’s earlier saved publishing request first.',
        );
      storage.setItem(key, JSON.stringify(value));
    } else storage.removeItem(key);
    context.cache?.rememberState(key, value);
  }
  const availableAccounts = (campaign: Campaign) =>
    resolvedShareAccounts(
      campaign,
      context.getAccounts(),
      requireShareAccountChoice(campaign, context.getAccountChoice()),
    );
  const currentDestinations = (campaign: Campaign, ids?: readonly string[]) =>
    shareDestinationSubset(
      reviewDestinations(campaign, availableAccounts(campaign)),
      ids,
    );
  function binding(campaign: Campaign, command: ShareCommand) {
    return canonicalJson({
      eventId: campaign.id,
      revision: campaign.revision,
      eventBasis: eventFingerprint(campaign),
      args: command.args,
      accountChoice: (() => {
        const choice = requireShareAccountChoice(
          campaign,
          context.getAccountChoice(),
        );
        return {
          source: choice.source,
          accountIds: choice.accountIds,
          organizationId: choice.organizationId,
        };
      })(),
      destinations: currentDestinations(campaign).map((d) => ({
        ...reviewIntentFor(campaign, d),
        scope: shareCaptionScope(campaign, d),
      })),
      uploads: campaign.shareDraft?.uploads ?? [],
      accounts: context.getAccounts().map((a) => ({
        id: a.id,
        profileId: a.profileId,
        groupId: a.groupId,
        platform: a.platform,
        status: a.status,
        unavailable: a.unavailable,
        name: a.name,
        username: a.username,
        connectionName: a.connectionName,
        provider: a.provider,
        placementId: a.placementId,
        expiresAt: a.expiresAt,
      })),
    });
  }
  async function nativeMedia(
    campaign: Campaign,
    destination: Destination,
    account: SocialAccount,
    signal: AbortSignal,
  ) {
    if (context.prepareMedia)
      return context.prepareMedia(campaign, destination, account, signal);
    const posters = (destination.canvasIds ?? []).map((id) =>
      canvasesFor(campaign).find((c) => c.id === id),
    );
    if (!posters.length || posters.some((c) => !c?.document.layers.length))
      throw Error('Choose completed posters for this sharing draft.');
    const frame = shareReviewFrame(
        posters[0]!,
        account,
        sharePostType(destination),
      ),
      presentation =
        destination.placement === 'story'
          ? ('story' as const)
          : ('feed' as const);
    const media: SocialMedia[] = [];
    for (const canvas of posters) {
      signal.throwIfAborted();
      const fingerprint = await canvasFingerprint(canvas!);
      const saved = context
        .getCampaign()
        .shareDraft?.uploads.find(
          (m) =>
            m.canvasId === canvas!.id &&
            m.sourceFingerprint === fingerprint &&
            m.width === frame.width &&
            m.height === frame.height &&
            m.presentation === presentation,
        );
      if (saved) {
        media.push(saved);
        continue;
      }
      const key = `share:media:${campaign.id}:${canvas!.id}:${fingerprint}:${presentation}:${frame.width}x${frame.height}`;
      let pending = mediaJobs.get(key);
      if (!pending) {
        const upload = async () => {
          const blob = await socialPosterBlob(canvas!, frame);
          signal.throwIfAborted();
          return uploadSocialMedia(blob, `${canvas!.name || 'Poster'}.jpg`, {
            canvasId: canvas!.id,
            sourceFingerprint: fingerprint,
            presentation,
            signal,
          });
        };
        pending = context.cache ? context.cache.read(key, upload) : upload();
        mediaJobs.set(key, pending);
        void pending.finally(() => mediaJobs.delete(key)).catch(() => {});
      }
      media.push(await pending);
    }
    return media;
  }
  async function savedTargets(campaign: Campaign, ids?: readonly string[]) {
    const targets: PublishTarget[] = [];
    const page = await api<EventRegistration>(
      `/api/events/${campaign.id}/registration`,
    ).catch(() => null);
    const pagePath = page ? eventPagePath(page) : null;
    const pageLink = pagePath ? location.origin + pagePath : null;
    for (const d of currentDestinations(campaign, ids)) {
      if (d.options?.carouselGroupId) {
        const group = shareSelection(campaign, d);
        if (canonicalJson(group.canvasIds) !== canonicalJson(d.canvasIds))
          throw Error(
            'The saved carousel group changed. Prepare its current exact order before review.',
          );
      }
      const account = context.getAccounts().find((a) => a.id === d.accountId)!;
      if (sharePostType(d) === 'thumbnail')
        throw Error(
          'YouTube thumbnails are download-only; they cannot be submitted for publishing.',
        );
      const posters = (d.canvasIds ?? []).map((id) =>
        canvasesFor(campaign).find((c) => c.id === id),
      );
      if (!posters.length || posters.some((c) => !c?.document.layers.length))
        throw Error(`Choose completed posters for ${account.name}.`);
      if (
        supportsCaption(d.placement) &&
        (d.captionBasis !== eventFingerprint(campaign) ||
          (d.options?.captionScope &&
            d.options.captionScope !== shareCaptionScope(campaign, d)))
      )
        throw Error(
          `Review ${account.name}’s caption against the current Event and posters.`,
        );
      const frame = shareReviewFrame(posters[0]!, account, sharePostType(d)),
        media: SocialMedia[] = [];
      for (const canvas of posters) {
        const fingerprint = await canvasFingerprint(canvas!);
        const upload = campaign.shareDraft?.uploads.find(
          (m) =>
            m.canvasId === canvas!.id &&
            m.sourceFingerprint === fingerprint &&
            m.width === frame.width &&
            m.height === frame.height &&
            m.presentation === (d.placement === 'story' ? 'story' : 'feed'),
        );
        if (!upload)
          throw Error(
            'Prepare this sharing draft’s images before requesting confirmation.',
          );
        media.push(upload);
      }
      const target: PublishTarget = withoutPreviewConsent({
        id: d.id,
        accountId: d.accountId,
        format: d.placement,
        caption: supportsCaption(d.placement) ? d.caption : '',
        captionBasis: d.captionBasis ?? '',
        media,
        options: shareOptionsFor(campaign, d),
        ...(pageLink &&
        !postLinkLimit(
          account.platform,
          d.placement,
          shareOptionsFor(campaign, d).postType,
        )
          ? { link: pageLink }
          : {}),
      });
      // Validate everything except the two preview/consent checks. Those checks
      // run unfiltered only after the browser has displayed the prepared media.
      // Do not send placeholder consent to the server's read-only preflight.
      const issues = targetIssues(
        target,
        account,
        !!services().socialSandbox,
      ).filter(
        (issue) =>
          account.platform !== 'tiktok' ||
          ![
            'Choose TikTok privacy and disclosures, preview the post, then confirm consent.',
            'Preview and confirm the current TikTok content.',
          ].includes(issue),
      );
      if (
        account.platform === 'tiktok' &&
        (!target.options.privacy || !target.options.commercialContentType)
      )
        issues.push('Choose TikTok privacy and disclosures.');
      if (issues.length) throw Error(`${account.name}: ${issues.join(' ')}`);
      targets.push(target);
    }
    if (!targets.length)
      throw Error('Prepare at least one account and post type first.');
    return targets;
  }
  async function prepare(
    command: Extract<ShareCommand, { tool: 'prepare_share' }>,
    signal: AbortSignal,
  ): Promise<StudioToolResult> {
    const before = scope(command, signal),
      args = studioToolSchemas.prepare_share.parse(command.args);
    if (before.revision !== command.revision)
      return failure('The Event changed. Prepare its current revision.');
    const accounts = availableAccounts(before);
    if (args.selection && args.canvasIds)
      return failure(
        'Choose either a typed media selection or legacy poster IDs.',
      );
    const supplied = args.accountIds
      ? (() => {
          if (
            !args.placement ||
            new Set(args.accountIds).size !== args.accountIds.length ||
            args.destinations?.some(
              (d) => !args.accountIds!.includes(d.accountId),
            ) ||
            new Set(args.destinations?.map((d) => d.accountId)).size !==
              (args.destinations?.length ?? 0)
          )
            throw Error(
              'Use unique accountIds with one placement, or per-account/type destinations for mixed posts.',
            );
          return args.accountIds.map((accountId) => ({
            accountId,
            ...args.destinations?.find((d) => d.accountId === accountId),
          }));
        })()
      : args.destinations;
    if (!supplied?.length)
      return failure(
        'Choose per-account/type destinations or accountIds and a placement.',
      );
    if (supplied.some((i) => !accounts.some((a) => a.id === i.accountId)))
      return failure(
        'An account is excluded by this Event’s account choices. Use manage_workspace with action event_accounts to explicitly change the Event override, or update connected accounts in Event details, then prepare again.',
      );
    const intents: SharePreparationIntent[] = supplied.map((input) => {
      const placement = input.placement ?? args.placement;
      if (!placement)
        throw Error('Each destination needs its supported post type.');
      let selection: ShareMediaSelection | undefined =
        input.selection ?? args.selection;
      if (!selection && args.canvasIds) {
        const bound = before.destinations.find(
          (d) =>
            d.accountId === input.accountId && sharePostType(d) === placement,
        )?.options?.carouselGroupId;
        const match =
          placement === 'carousel'
            ? before.carouselGroups?.find(
                (g) =>
                  canonicalJson(g.canvasIds) ===
                    canonicalJson(args.canvasIds) &&
                  (!bound || g.id === bound),
              )
            : undefined;
        if (
          placement === 'carousel' &&
          (bound || manualShareGroups(before).length) &&
          !match
        )
          throw Error(
            'This carousel is bound to a saved group. Use selection mode custom to deliberately detach and change its posters.',
          );
        selection = match
          ? { mode: 'group', groupId: match.id }
          : { mode: 'custom', canvasIds: args.canvasIds };
      }
      return {
        ...input,
        placement,
        selection,
        options: input.options
          ? agentOptionsSchema.parse(input.options)
          : undefined,
      };
    });
    if (
      new Set(intents.map((i) => `${i.accountId}:${i.placement}`)).size !==
      intents.length
    )
      return failure('Each account and post type may appear only once.');
    if (
      intents.some((i) => {
        const a = accounts.find((a) => a.id === i.accountId)!;
        return (
          !shareTypesFor(a).includes(i.placement) ||
          (args.mode !== 'remove' && (a.status !== 'active' || a.unavailable))
        );
      })
    )
      return failure(
        'Choose active, owned accounts that support each post type.',
      );
    if (args.mode !== 'remove' && !manualShareGroups(before).length) {
      for (const intent of intents) {
        if (
          intent.placement !== 'carousel' ||
          intent.selection ||
          before.destinations.some(
            (d) =>
              d.accountId === intent.accountId &&
              sharePostType(d) === 'carousel' &&
              (d.canvasIds?.length || d.options?.carouselGroupId),
          )
        )
          continue;
        const inferred = await request<{ canvasIds: string[] }>(
          '/api/social/carousel',
          {
            method: 'POST',
            signal,
            body: JSON.stringify({
              eventId: before.id,
              revision: before.revision,
              accountId: intent.accountId,
            }),
          },
        );
        if (inferred.canvasIds.length < 2)
          return failure(
            'Saved text does not establish a coherent carousel. Choose exact poster IDs manually or save a carousel group.',
          );
        intent.selection = { mode: 'custom', canvasIds: inferred.canvasIds };
      }
    }
    if (scope(command, signal) !== before)
      return failure(
        'The Event changed while choosing posters. Prepare its current draft again.',
      );
    // Account changes may arrive while inference is pending; they cannot widen this operation.
    if (
      intents.some(
        (i) => !availableAccounts(before).some((a) => a.id === i.accountId),
      )
    )
      return failure(
        'The Event’s account choices changed. Prepare its current choices again.',
      );
    let prepared: ReturnType<typeof prepareShareDestinations>;
    try {
      prepared = prepareShareDestinations(before, accounts, intents, args.mode);
    } catch (error) {
      return failure(
        error instanceof Error
          ? error.message
          : 'Choose valid sharing destinations and posters.',
      );
    }
    const next = prepared.campaign;
    scope(command, signal);
    context.change((c) =>
      c.id === before.id && c.revision === before.revision ? next : c,
    );
    await context.save();
    const selected =
      args.mode === 'remove'
        ? []
        : currentDestinations(context.getCampaign(), prepared.destinationIds);
    await Promise.all(
      selected.map((destination) =>
        work.run(
          `prepare:${command.operationId}:${destination.id}`,
          async () => {
            signal.throwIfAborted();
            const snapshot = scope(command, signal),
              d = snapshot.destinations.find(
                (row) => row.id === destination.id,
              );
            if (
              !d ||
              d.enabled === false ||
              !snapshot.shareDraft?.accountIds?.includes(d.accountId)
            )
              return;
            const account = availableAccounts(snapshot).find(
              (a) => a.id === d.accountId,
            );
            if (!account)
              throw Error(
                'The Event’s account choices changed. Prepare its current choices again.',
              );
            if (
              !d.caption &&
              supportsCaption(d.placement) &&
              (services().copywriting ?? services().ai)
            ) {
              const caption = await request<{ caption: string }>(
                '/api/captions',
                {
                  method: 'POST',
                  signal,
                  body: JSON.stringify({
                    ...captionSource(snapshot),
                    designId: snapshot.id,
                    campaignId: snapshot.campaignId,
                    platform: account.platform,
                    format: 'post',
                    postType: sharePostType(d),
                    tone: 'Warm & inviting',
                    instruction: args.instruction,
                    freshness: false,
                  }),
                },
              );
              scope(command, signal);
              context.change((c) =>
                c.destinations.find((row) => row.id === d.id) !== d
                  ? c
                  : applyShareCaption(
                      c,
                      {
                        eventId: snapshot.id,
                        destinationId: d.id,
                        before: d.caption,
                        basis: eventFingerprint(snapshot),
                        scope: shareCaptionScope(snapshot, d),
                        editVersion: 0,
                      },
                      caption.caption,
                      0,
                    ),
              );
            }
            const media = await nativeMedia(snapshot, d, account, signal);
            scope(command, signal);
            context.change((c) =>
              c.id !== snapshot.id || !c.shareDraft
                ? c
                : {
                    ...c,
                    shareDraft: {
                      ...c.shareDraft,
                      uploads: [
                        ...c.shareDraft.uploads.filter(
                          (m) =>
                            !media.some(
                              (a) =>
                                a.canvasId === m.canvasId &&
                                a.width === m.width &&
                                a.height === m.height &&
                                a.presentation === m.presentation,
                            ),
                        ),
                        ...media,
                      ].slice(-25),
                    },
                  },
            );
          },
        ),
      ),
    );
    scope(command, signal);
    const saved = await context.save();
    let readiness =
      args.mode === 'remove'
        ? 'Selected post types removed.'
        : 'Ready for exact review.';
    try {
      if (args.mode !== 'remove')
        await savedTargets(saved, prepared.destinationIds);
    } catch (e) {
      readiness =
        e instanceof Error ? e.message : 'Review the native draft fields.';
    }
    return {
      status: 'completed',
      summary: `Sharing draft saved. ${readiness}`,
      canvasIds: [...new Set(selected.flatMap((d) => d.canvasIds ?? []))],
      data: {
        draftId: saved.id,
        destinationIds: prepared.destinationIds,
      },
    };
  }
  async function submit(
    command: Extract<ShareCommand, { tool: 'submit_share' }>,
    execution: Execution,
  ): Promise<StudioToolResult> {
    const { signal, confirmed } = execution,
      campaign = scope(command, signal),
      key = canonicalJson(command.args);
    // A failed refresh must not leave a previously issued approval usable.
    if (!confirmed) reviews.delete(command.operationId);
    if (!services().publishing)
      return failure('Publishing is unavailable in this workspace.');
    const action = command.args.action;
    if (
      (action === 'cancel_schedule' || action === 'retry_failed') &&
      command.args.destinationIds !== undefined
    )
      return failure(
        'Retry and cancel use an exact receipt ID, without a destination subset.',
      );
    if (action === 'cancel_schedule' || action === 'retry_failed') {
      const nativeAction = action === 'retry_failed' ? 'retry' : 'cancel';
      const receipt = (
        await request<{ delivery: SocialDelivery }>(
          `/api/publish/${encodeURIComponent(command.args.draftId)}`,
          { signal },
        )
      ).delivery;
      if (receipt.designId !== campaign.id)
        return failure('That receipt belongs to another Event.');
      const attempted = receiptAttempts.get(command.operationId);
      const recovering =
        confirmed &&
        attempted?.id === receipt.id &&
        attempted.action === nativeAction;
      if (
        !recovering &&
        !(nativeAction === 'retry' ? receipt.canRetry : receipt.canCancel)
      )
        return failure(
          'That Event receipt is not eligible for this action. Only confirmed failures can retry, and only safe schedules can cancel.',
        );
      const summary = `${nativeAction === 'retry' ? 'Retry failed' : 'Cancel scheduled'} ${PLATFORM_NAMES[receipt.account.platform]} ${receipt.options.postType ?? receipt.format} for ${receipt.account.name}${receipt.options.recipientName ? ` to ${receipt.options.recipientName}` : ''}.\n${receipt.scheduledAt ? `Scheduled: ${receipt.scheduledAt}\n` : ''}Caption: ${receipt.caption}\nPosters: ${receipt.media.map((m) => m.name).join(', ')}\nReceipt: ${receipt.id}`;
      if (!confirmed) {
        const review = createStudioShareReview({
          operationId: command.operationId,
          eventId: campaign.id,
          revision: command.revision,
          action,
          recovery: false,
          destinations: [
            reviewDestination(receipt, receipt.account, {
              at: receipt.scheduledAt ?? null,
              label:
                receipt.label ||
                (receipt.scheduledAt ? 'Scheduled' : 'Publish now'),
              timeZone: null,
            }),
          ],
        });
        const value: Reviewed = {
          key,
          binding: canonicalJson(receipt),
          summary,
          receipt: structuredClone(receipt),
          action: nativeAction,
          review,
        };
        keep(reviews, command.operationId, value);
        return withStudioNativeReview(
          {
            status: 'needs_confirmation',
            summary:
              summary.length <= 3900
                ? summary
                : `Review ${nativeAction} for ${receipt.account.name}.`,
          },
          review,
        );
      }
      const reviewed = reviews.get(command.operationId);
      if (
        !reviewed ||
        reviewed.key !== key ||
        (!recovering && reviewed.binding !== canonicalJson(receipt)) ||
        (recovering &&
          (!reviewed.receipt ||
            receiptContent(reviewed.receipt) !== receiptContent(receipt)))
      )
        return failure('The receipt changed after review. Review it again.');
      if (
        !studioReviewEvidenceMatches(reviewed.review, execution.reviewEvidence)
      )
        return failure(
          'Load and review every prepared image in Chat before confirming this action.',
        );
      signal.throwIfAborted();
      keep(receiptAttempts, command.operationId, {
        id: receipt.id,
        action: nativeAction,
      });
      let updated: SocialDelivery;
      try {
        updated = (
          await request<{ delivery: SocialDelivery }>(
            `/api/publish/${encodeURIComponent(receipt.id)}`,
            {
              method: 'POST',
              signal,
              body: JSON.stringify({
                action: nativeAction,
                requestId: command.operationId,
              }),
            },
          )
        ).delivery;
      } catch (e) {
        if (
          [400, 401, 403, 404, 409, 413, 422, 429].includes(
            (e as { status?: number }).status ?? 0,
          )
        )
          receiptAttempts.delete(command.operationId);
        throw e;
      }
      context.onReceipts?.([updated]);
      context.cache?.invalidatePrefix('/api/publish');
      return {
        status: updated.status === 'cancelled' ? 'completed' : 'accepted',
        summary: `Receipt ${updated.id}: ${updated.status}.`,
        receiptIds: [updated.id],
      };
    }
    if (command.args.draftId !== campaign.id)
      return failure(
        'Use the current Event ID as the native sharing draft ID.',
      );
    const pending = readPending(campaign.id);
    if (pending && pending.requestId !== command.operationId)
      return failure(
        'Recover the Event’s saved publishing request before sending another.',
      );
    let reviewed = reviews.get(command.operationId);
    if (!confirmed) {
      if (campaign.revision !== command.revision)
        return failure('The Event changed. Review its current revision.');
      const originalBinding = pending
        ? canonicalJson(pending)
        : binding(campaign, command);
      if (
        pending &&
        command.args.destinationIds !== undefined &&
        (command.args.destinationIds.length !== pending.targets.length ||
          new Set(command.args.destinationIds).size !==
            pending.targets.length ||
          pending.targets.some(
            (t) => !command.args.destinationIds!.includes(t.id),
          ))
      )
        return failure(
          'The saved request must be recovered with its exact original destination set.',
        );
      const targets =
        pending?.targets ??
        (await savedTargets(campaign, command.args.destinationIds));
      const at = pending
          ? pending.schedules[0].at
          : action === 'schedule'
            ? command.args.scheduledAt
            : null,
        zone = command.args.timeZone;
      if (!pending && action === 'schedule' && (!at || !zone))
        return failure(
          'Scheduling requires an exact future time and a named time zone.',
        );
      if (zone) new Intl.DateTimeFormat('en', { timeZone: zone });
      const schedules = [
        {
          id: command.operationId,
          label: zone ? `Scheduled · ${zone}` : 'Announcement',
          at,
        },
      ];
      const issues = pending ? [] : scheduleIssues(schedules);
      if (issues.length) return failure(issues.join(' '));
      const input =
        pending ??
        publishRequestSchema.parse({
          requestId: command.operationId,
          designId: campaign.id,
          sourceRevision: campaign.revision,
          targets,
          schedules,
        });
      const previewTargets = input.targets.filter(
        (t) =>
          context.getAccounts().find((a) => a.id === t.accountId)?.platform !==
          'tiktok',
      );
      const checked =
        pending || !previewTargets.length
          ? { valid: true as const }
          : await request<Preflight>('/api/social/review', {
              method: 'POST',
              signal,
              body: JSON.stringify({ ...input, targets: previewTargets }),
            });
      const rows = targets.map((target) => {
        const account = context
          .getAccounts()
          .find((a) => a.id === target.accountId)!;
        const destination = checked.destinations?.find(
          (d) => d.id === target.id,
        )?.destination;
        if (!account)
          throw Error(
            'Reconnect the saved request’s account before checking its receipt.',
          );
        return `${account.name} · ${PLATFORM_NAMES[account.platform]} · ${SHARE_TYPE_NAMES[target.options.postType ?? (target.format === 'story' ? 'story' : 'post')]}${destination ? `\nDestination: ${destination.name} (${destination.id})` : target.options.conversationId ? `\nConversation: ${target.options.recipientName ? target.options.recipientName + ' · ' : ''}${target.options.conversationId}` : target.options.destinationId ? `\nChannel: ${target.options.destinationId}` : ''}\nPosters, in order: ${target.media.map((m) => m.name).join(' → ')}\n${target.caption ? `Caption:\n${target.caption}\n` : ''}${target.options.title ? `Title: ${target.options.title}\n` : ''}${target.options.altText ? `Alt text: ${target.options.altText}\n` : ''}${account.platform === 'tiktok' ? `Privacy: ${target.options.privacy}. Disclosure: ${target.options.commercialContentType}. Comments: ${target.options.allowComment ? 'on' : 'off'}. Confirming gives TikTok publishing consent.\n` : ''}${target.options.musicSoundId ? `Music: ${target.options.musicSoundId}\n` : target.options.autoAddMusic ? 'Music: TikTok automatic selection\n' : ''}${target.options.collaborators?.length ? `Collaborators: ${target.options.collaborators.join(', ')}\n` : ''}${target.options.userTags?.length ? `Tags: ${target.options.userTags.map((t) => `@${t.username} on poster ${t.mediaIndex + 1} at ${Math.round(t.x * 100)}% from left, ${Math.round(t.y * 100)}% from top`).join('; ')}\n` : ''}`;
      });
      const timing = pending
        ? `Check saved request ${pending.requestId}. Original timing: ${pending.schedules.map((s) => (s.at ? `${s.at} (${s.label})` : 'publish now')).join('; ')}.`
        : at
          ? `Schedule for ${new Intl.DateTimeFormat('en', { dateStyle: 'full', timeStyle: 'short', timeZone: zone! }).format(new Date(at))} (${zone})`
          : 'Publish now';
      const summary = `${timing}\n\n${rows.join('\n')}`;
      scope(command, signal);
      if (
        !pending &&
        originalBinding !== binding(context.getCampaign(), command)
      )
        return failure(
          'The sharing draft changed while preparing its review. Review it again.',
        );
      const unsigned = pending
        ? input
        : {
            ...input,
            targets: input.targets.map(withoutPreviewConsent),
          };
      const review = createStudioShareReview({
        operationId: command.operationId,
        eventId: campaign.id,
        revision: command.revision,
        action,
        recovery: !!pending,
        destinations: input.schedules.flatMap((schedule) =>
          input.targets.map((t) => {
            const account = context
              .getAccounts()
              .find((a) => a.id === t.accountId)!;
            const override = supportsCaption(t.format)
              ? schedule.captions?.[t.id]
              : undefined;
            return reviewDestination(
              { ...t, caption: override?.text ?? t.caption },
              account,
              {
                at: schedule.at,
                label: schedule.label,
                timeZone: pending ? null : zone,
              },
              checked.destinations?.find((d) => d.id === t.id)?.destination,
            );
          }),
        ),
      });
      reviewed = {
        key,
        binding: originalBinding,
        summary,
        request: structuredClone(unsigned),
        review,
      };
      keep(reviews, command.operationId, reviewed);
      return withStudioNativeReview(
        {
          status: 'needs_confirmation',
          summary:
            summary.length <= 3900
              ? summary
              : `${timing}. Review the full captions and images for ${review.destinations.length} destinations in Chat.`,
          canvasIds: [
            ...new Set(
              targets.flatMap((t) =>
                t.media.flatMap((m) => (m.canvasId ? [m.canvasId] : [])),
              ),
            ),
          ],
        },
        review,
      );
    }
    if (
      !reviewed?.request ||
      reviewed.key !== key ||
      (!pending && reviewed.binding !== binding(campaign, command))
    )
      return failure(
        'The sharing draft changed after review. Review its exact current content before publishing.',
      );
    if (writing) return failure('A sharing request is already being accepted.');
    if (!studioReviewEvidenceMatches(reviewed.review, execution.reviewEvidence))
      return failure(
        'Load and review every prepared image in Chat before confirming this action.',
      );
    const authorized = {
      ...reviewed.request,
      targets: reviewed.request.targets.map((t) =>
        context.getAccounts().find((a) => a.id === t.accountId)?.platform ===
        'tiktok'
          ? {
              ...t,
              options: {
                ...t.options,
                contentPreviewConfirmed: true,
                expressConsentGiven: true,
                previewBasis: socialPreviewBasis(t),
              },
            }
          : t,
      ),
    };
    if (pending && canonicalJson(pending) !== canonicalJson(authorized))
      return failure(
        'The saved publishing request changed after review. Review it again.',
      );
    const input = pending ?? authorized;
    writing = true;
    let accepted = false;
    let acceptedIds: string[] = [];
    try {
      scope(command, signal);
      if (
        !pending &&
        input.targets.some(
          (t) =>
            context.getAccounts().find((a) => a.id === t.accountId)
              ?.platform === 'tiktok',
        )
      ) {
        // Native creator/recipient validation now receives real displayed-preview
        // evidence. No publishing write has happened yet.
        await request<Preflight>('/api/social/review', {
          method: 'POST',
          signal,
          body: JSON.stringify(input),
        });
        scope(command, signal);
        if (reviewed.binding !== binding(context.getCampaign(), command))
          return failure(
            'The sharing draft changed during confirmation. Review it again.',
          );
      }
      savePending(input, campaign.id);
      const batch = await request<SocialBatch>('/api/publish', {
        method: 'POST',
        signal,
        body: JSON.stringify(input),
      });
      if (batch.requestId !== input.requestId || !batch.deliveries.length)
        throw Error('The saved request has no confirmed receipt yet.');
      accepted = true;
      acceptedIds = batch.deliveries.map((d) => d.id);
      context.onReceipts?.(batch.deliveries);
      context.cache?.invalidatePrefix('/api/publish');
      context.change((c) => retireAcceptedShareDraft(c, input));
      await context.save();
      savePending(null, campaign.id);
      return {
        status: 'accepted',
        summary: `${batch.deliveries.length} delivery receipt${batch.deliveries.length === 1 ? '' : 's'} accepted: ${batch.deliveries.map((d) => `${d.account.name}: ${d.status}`).join('; ')}. Acceptance is not confirmation of publication.`,
        receiptIds: batch.deliveries.map((d) => d.id),
      };
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (
        !pending &&
        !accepted &&
        status &&
        [400, 401, 403, 404, 409, 413, 422, 429].includes(status)
      )
        savePending(null, campaign.id);
      if (accepted)
        return {
          status: 'accepted',
          summary:
            'Delivery receipts were accepted. The exact recovery request is retained until the draft can finish saving.',
          receiptIds: acceptedIds,
        };
      throw e;
    } finally {
      writing = false;
    }
  }
  async function run(
    command: ShareCommand,
    execution: Execution,
  ): Promise<StudioToolResult> {
    try {
      const result =
        command.tool === 'prepare_share'
          ? await prepare(command, execution.signal)
          : await submit(command, execution);
      if (['completed', 'accepted'].includes(result.status))
        keep(results, command.operationId, result);
      return result;
    } catch (e) {
      if (execution.signal.aborted)
        return {
          status: 'cancelled',
          summary:
            'Stopped. Any accepted publishing request remains saved for receipt recovery.',
        };
      return {
        status: 'failed',
        summary: (e instanceof Error
          ? e.message
          : 'Sharing could not be completed.'
        ).slice(0, 3900),
      };
    }
  }
  return {
    execute(
      command: StudioCommand,
      execution: Execution,
    ): Promise<StudioToolResult> {
      if (command.tool !== 'prepare_share' && command.tool !== 'submit_share')
        return Promise.resolve(
          failure('This adapter handles native sharing only.'),
        );
      const commandKey = canonicalJson(command),
        previousKey = operationKeys.get(command.operationId);
      if (previousKey && previousKey !== commandKey)
        return Promise.resolve(
          failure(
            'This operation ID already belongs to a different reviewed command.',
          ),
        );
      keep(operationKeys, command.operationId, commandKey);
      const completed = results.get(command.operationId);
      if (completed) return Promise.resolve(completed);
      const key = `${command.operationId}:${execution.confirmed}`,
        active = inFlight.get(key);
      if (active) return active;
      const task = run(command, execution);
      inFlight.set(key, task);
      void task.finally(() => inFlight.delete(key));
      return task;
    },
  };
}
