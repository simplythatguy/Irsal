import { z } from 'zod';
import { api } from './client.ts';
import type { ReadCache } from './read-cache.ts';
import {
  analyticsQuery,
  analyticsRange,
  type AnalyticsPage,
} from './analytics-cache.ts';
import {
  eventMonitoringPosts,
  monitoringMetric,
  monitoringMetrics,
} from './event-monitoring.ts';
import { shareTypesFor } from './share-review.ts';
import { canonicalJson } from './social-state.ts';
import { socialWrite } from './social-operation-client.ts';
import type {
  SocialAccount,
  SocialAccountsResponse,
  SocialComment,
  SocialCommentsResponse,
  SocialDelivery,
} from './social-contract.ts';
import type { DestinationOptions } from './social-destination-contract.ts';
import type {
  AudienceDetail,
  AudienceList,
} from './social-audience-contract.ts';
import type {
  InboxList,
  InboxOperation,
  InboxThread,
} from './social-inbox-contract.ts';
import {
  studioToolResultSchema,
  type StudioCommand,
  type StudioToolResult,
} from './studio-tools.ts';

export type MonitoringAdapterContext = {
  cache: ReadCache;
  eventId: string;
  getCurrentEventId?: () => string | null;
  getCurrentRevision?: () => number;
  now?: () => number;
};
type Options = { signal: AbortSignal; confirmed: boolean };
type MonitoringCommand = Extract<
  StudioCommand,
  { tool: 'read_monitoring' | 'act_monitoring' }
>;
type Section =
  | 'accounts'
  | 'deliveries'
  | 'metrics'
  | 'comments'
  | 'inbox'
  | 'contacts';
type Target =
  | { kind: 'account'; accountId: string }
  | { kind: 'inbox-account'; accountId: string }
  | { kind: 'comment'; deliveryId: string; commentId: string; url: string }
  | { kind: 'conversation'; accountId: string; conversationId: string }
  | { kind: 'contact'; accountId: string; contactId: string }
  | {
      kind: 'page';
      section: Section;
      url: string;
      deliveryId?: string;
      accountId?: string;
      conversationId?: string;
      offset?: number;
    };
type TargetEntry = { id: string; eventId: string; target: Target };
type Review = {
  eventId: string;
  fingerprint: string;
  summary: string;
  url: string;
  method: 'POST' | 'PATCH';
  payload: { requestId: string } & Record<string, unknown>;
  createdAt: number;
  attempted: boolean;
  locked: boolean;
  unverifiedReceipt?: boolean;
  result?: StudioToolResult;
  commentCheck?: {
    deliveryId: string;
    commentId: string;
    url: string;
    fingerprint: string;
  };
};
type PendingReview = { fingerprint: string; ready: Promise<Review> };
const targetsKey = 'monitoring-agent:targets';
const reviewKey = (id: string) => 'monitoring-agent:review:' + id;
const short = (value: string | null | undefined, size = 200) =>
  value?.slice(0, size) ?? '';
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

function result(
  status: StudioToolResult['status'],
  summary: string,
  data?: unknown,
  receiptIds?: string[],
): StudioToolResult {
  return studioToolResultSchema.parse({
    status,
    summary,
    ...(data === undefined ? {} : { data: JSON.parse(JSON.stringify(data)) }),
    ...(receiptIds ? { receiptIds } : {}),
  });
}
function assertScope(
  command: StudioCommand,
  options: Options,
  context: MonitoringAdapterContext,
) {
  options.signal.throwIfAborted();
  if (
    command.eventId !== context.eventId ||
    (context.getCurrentEventId &&
      context.getCurrentEventId() !== context.eventId) ||
    (context.getCurrentRevision &&
      context.getCurrentRevision() !== command.revision)
  )
    throw new Error(
      'The selected event changed. Return to the original event before continuing.',
    );
}
function rememberTarget(context: MonitoringAdapterContext, target: Target) {
  const rows = context.cache.peekState<TargetEntry[]>(targetsKey) ?? [];
  const existing = rows.find(
    (row) =>
      row.eventId === context.eventId &&
      canonicalJson(row.target) === canonicalJson(target),
  );
  if (existing) return existing.id;
  const id = 'monitoring:' + crypto.randomUUID();
  context.cache.rememberState(targetsKey, [
    ...rows.slice(-239),
    { id, eventId: context.eventId, target },
  ]);
  return id;
}
function targetFor(context: MonitoringAdapterContext, id: string | null) {
  return (context.cache.peekState<TargetEntry[]>(targetsKey) ?? []).find(
    (row) => row.id === id && row.eventId === context.eventId,
  )?.target;
}
async function read<T>(
  url: string,
  context: MonitoringAdapterContext,
  signal: AbortSignal,
  fresh = false,
): Promise<T> {
  signal.throwIfAborted();
  // Shared GETs may outlive a single assistant turn; no aborted turn consumes them.
  const parsed = new URL(url, 'https://local.invalid');
  // Match the native components' first-page cache identities. Later pages keep
  // their exact query scope; neither path can inherit another account's rows.
  const commentId = /^\/api\/publish\/([^/]+)\/comments$/.exec(
    parsed.pathname,
  )?.[1];
  const key =
    commentId && parsed.search === '?page=1'
      ? 'comments:' + commentId
      : parsed.pathname === '/api/social/inbox' &&
          parsed.searchParams.has('conversation') &&
          !parsed.searchParams.has('cursor')
        ? `inbox-thread:${parsed.searchParams.get('account')}:${parsed.searchParams.get('conversation')}`
        : url;
  const data = await context.cache.read(
    key,
    (sharedSignal) => api<T>(url, { signal: sharedSignal }),
    fresh,
    signal,
  );
  signal.throwIfAborted();
  return data;
}
function identity(account: Pick<SocialAccount, 'id' | 'name' | 'platform'>) {
  return `${JSON.stringify(short(account.name))} on ${account.platform}`;
}
function deliveryView(delivery: SocialDelivery) {
  return {
    id: delivery.id,
    eventId: delivery.designId,
    accountId: delivery.account.id,
    account: short(delivery.account.name),
    platform: delivery.account.platform,
    placement: delivery.options.postType ?? delivery.format,
    status: delivery.status,
    sandbox: delivery.sandbox,
    captionPreview: short(delivery.caption, 350),
    publishedAt: delivery.publishedAt,
    scheduledAt: delivery.scheduledAt,
    error: short(delivery.error),
    canRetry: delivery.canRetry,
    canCancel: delivery.canCancel,
  };
}
async function ownedDelivery(
  id: string,
  context: MonitoringAdapterContext,
  signal: AbortSignal,
  fresh = false,
) {
  if (!uuid.test(id))
    throw new Error('Choose an Irsal delivery from Monitoring first.');
  const { delivery } = await read<{ delivery: SocialDelivery }>(
    '/api/publish/' + id,
    context,
    signal,
    fresh,
  );
  if (
    delivery.id !== id ||
    delivery.designId !== context.eventId ||
    delivery.hiddenAt
  )
    throw new Error('This delivery does not belong to this event.');
  return delivery;
}
function flattenComments(comments: SocialComment[]): SocialComment[] {
  return comments.flatMap((comment) => [
    comment,
    ...flattenComments(comment.replies ?? []),
  ]);
}
function commentFingerprint(
  delivery: SocialDelivery,
  comment: SocialComment | undefined,
) {
  return canonicalJson({
    account: delivery.account,
    status: delivery.status,
    comment: comment
      ? {
          id: comment.id,
          body: comment.body,
          author: comment.author,
          hidden: comment.hidden,
          actions: comment.actions
            ? { ...comment.actions, token: undefined }
            : null,
        }
      : null,
  });
}
function more(
  context: MonitoringAdapterContext,
  section: Section,
  url: string | null,
  extra: {
    deliveryId?: string;
    accountId?: string;
    conversationId?: string;
    offset?: number;
  } = {},
) {
  return url
    ? rememberTarget(context, { kind: 'page', section, url, ...extra })
    : null;
}
/** A provider page can be larger than the bounded model response. Never skip
 * the remainder of that page when returning its next cursor. */
function boundedPage<T>(
  items: T[],
  target: Target | undefined,
  context: MonitoringAdapterContext,
  section: Section,
  url: string,
  nextUrl: string | null,
  extra: {
    deliveryId?: string;
    accountId?: string;
    conversationId?: string;
  } = {},
  limit = 12,
) {
  const offset = target?.kind === 'page' ? (target.offset ?? 0) : 0;
  const rows = items.slice(offset, offset + limit);
  const nextTargetId =
    offset + rows.length < items.length
      ? more(context, section, url, { ...extra, offset: offset + rows.length })
      : more(context, section, nextUrl, extra);
  return { rows, nextTargetId, partial: !!nextTargetId };
}
async function accounts(
  context: MonitoringAdapterContext,
  signal: AbortSignal,
) {
  const response = await read<SocialAccountsResponse>(
    '/api/accounts',
    context,
    signal,
  );
  if (response.error) throw new Error(response.error);
  return response;
}
async function accountFor(
  id: string,
  context: MonitoringAdapterContext,
  signal: AbortSignal,
) {
  const response = await accounts(context, signal);
  const account = response.accounts.find((account) => account.id === id);
  if (!account)
    throw new Error('The connected account is no longer available.');
  return account;
}

async function readMonitoring(
  command: Extract<MonitoringCommand, { tool: 'read_monitoring' }>,
  options: Options,
  context: MonitoringAdapterContext,
) {
  const section = command.args.section;
  const target = targetFor(context, command.args.targetId);
  if (target?.kind === 'page' && target.section !== section)
    throw new Error(
      'Use this next-page target with its original Monitoring section.',
    );
  if (command.args.targetId?.startsWith('monitoring:') && !target)
    throw new Error('This Monitoring target expired. Read the section again.');
  if (section === 'accounts') {
    const response = await accounts(context, options.signal);
    const selectedId =
      target?.kind === 'account' || target?.kind === 'page'
        ? (target.accountId ?? null)
        : command.args.targetId;
    if (
      selectedId &&
      !response.accounts.some((account) => account.id === selectedId)
    )
      throw new Error('Account not found.');
    const page = boundedPage(
      response.accounts.filter(
        (account) => !selectedId || account.id === selectedId,
      ),
      selectedId ? undefined : target,
      context,
      section,
      '/api/accounts',
      null,
    );
    const data = await Promise.all(
      page.rows.map(async (account) => {
        let destinations: DestinationOptions | null = null;
        let destinationError: string | null = null;
        if (
          selectedId &&
          account.provider === 'zernio' &&
          ['discord', 'tiktok'].includes(account.platform)
        ) {
          try {
            destinations = await read<DestinationOptions>(
              '/api/social/destinations?' +
                new URLSearchParams({ account: account.id, kind: 'image' }),
              context,
              options.signal,
            );
          } catch (cause) {
            if (options.signal.aborted) throw cause;
            destinationError = short((cause as Error).message, 350);
          }
        }
        const channels = boundedPage(
          destinations?.choices ?? [],
          selectedId ? target : undefined,
          context,
          section,
          '/api/accounts',
          null,
          { accountId: account.id },
          24,
        );
        return {
          id: account.id,
          targetId: rememberTarget(context, {
            kind: 'account',
            accountId: account.id,
          }),
          name: short(account.name),
          platform: account.platform,
          status: account.status,
          supportedPlacements:
            account.unavailable || destinations?.canPost === false
              ? []
              : shareTypesFor(account),
          unavailable: short(account.unavailable),
          channelId: account.placementId,
          messagingAccountId:
            account.provider === 'zernio' ? account.profileId : null,
          channelSelection:
            account.platform === 'slack'
              ? 'This connected account is the channel destination.'
              : account.platform === 'discord'
                ? 'Read this account target for available channels.'
                : null,
          channels: destinations
            ? channels.rows.map((channel) => ({
                id: channel.id,
                name: short(channel.name),
              }))
            : null,
          nextChannelsTargetId: channels.nextTargetId,
          destinationError,
          sandbox: response.sandbox,
        };
      }),
    );
    return result(
      'completed',
      'Owned connected accounts. Account IDs are valid native Share targets. Thumbnail means download only; it does not publish to YouTube. Read an account target for its channel choices.',
      {
        scope: 'owner accounts',
        accounts: data,
        partial: page.partial,
        nextTargetId: page.nextTargetId,
        configured: response.configured,
        publishing: response.publishing,
      },
    );
  }
  if (section === 'deliveries') {
    if (command.args.targetId && target?.kind !== 'page') {
      const delivery = await ownedDelivery(
        command.args.targetId,
        context,
        options.signal,
      );
      return result(
        'completed',
        'Owned Irsal receipt for this event. Accepted or processed is not confirmed publication.',
        { scope: 'event', delivery: deliveryView(delivery) },
      );
    }
    const url =
      target?.kind === 'page'
        ? target.url
        : '/api/publish?' +
          new URLSearchParams({
            design: context.eventId,
            limit: '12',
            filter: 'all',
          });
    const page = await read<{
      deliveries: SocialDelivery[];
      nextCursor: string | null;
    }>(url, context, options.signal);
    const deliveries = page.deliveries.filter(
      (delivery) => delivery.designId === context.eventId && !delivery.hiddenAt,
    );
    const next = new URL(url, 'https://local.invalid');
    if (page.nextCursor) next.searchParams.set('cursor', page.nextCursor);
    const slice = boundedPage(
      deliveries,
      target,
      context,
      section,
      url,
      page.nextCursor ? next.pathname + next.search : null,
    );
    return result(
      'completed',
      'Irsal deliveries for this event only. Read nextTargetId if present before treating the list as complete.',
      {
        scope: 'event',
        deliveries: slice.rows.map(deliveryView),
        nextTargetId: slice.nextTargetId,
      },
    );
  }
  if (section === 'metrics') {
    const deliveryId =
      target?.kind === 'page' ? target.deliveryId : command.args.targetId;
    const delivery = deliveryId
      ? await ownedDelivery(deliveryId, context, options.signal)
      : null;
    // A selected old receipt can be read without inventing zero metrics merely
    // because it falls outside the default list window.
    const timestamp = delivery
      ? new Date(
          delivery.publishedAt ?? delivery.scheduledAt ?? delivery.createdAt,
        )
      : null;
    const day = timestamp
      ? `${timestamp.getFullYear()}-${String(timestamp.getMonth() + 1).padStart(2, '0')}-${String(timestamp.getDate()).padStart(2, '0')}`
      : null;
    const range = day ? { from: day, to: day } : analyticsRange(30);
    const url =
      target?.kind === 'page'
        ? target.url
        : analyticsQuery(range, '', '', undefined, {
            eventId: context.eventId,
          });
    const page = await read<AnalyticsPage>(url, context, options.signal);
    const eventPosts = eventMonitoringPosts(page.posts, context.eventId);
    const posts = deliveryId
      ? eventPosts.filter((post) => post.id === deliveryId)
      : eventPosts;
    const next = new URL(url, 'https://local.invalid');
    if (page.nextCursor) next.searchParams.set('cursor', page.nextCursor);
    const slice = boundedPage(
      posts,
      target,
      context,
      section,
      url,
      page.nextCursor ? next.pathname + next.search : null,
      deliveryId ? { deliveryId } : {},
    );
    return result(
      'completed',
      `Latest lifetime metrics for ${deliveryId ? 'the selected event receipt' : 'this event’s posts in the last 30 days'}. Null means unreported, not zero. These are cumulative snapshots, not period totals. Sandbox counts are test data. Read nextTargetId before treating an empty page as no matching metrics.`,
      {
        scope: 'event',
        sandbox: page.sandbox,
        posts: slice.rows.map((post) => ({
          ...deliveryView(post),
          metrics: Object.fromEntries(
            monitoringMetrics.map(({ key }) => [
              key,
              monitoringMetric(post, key),
            ]),
          ),
          unavailable: short(post.statsUnavailable),
        })),
        partial: slice.partial,
        nextTargetId: slice.nextTargetId,
      },
    );
  }
  if (section === 'comments') {
    const deliveryId =
      target?.kind === 'page' || target?.kind === 'comment'
        ? target.deliveryId
        : command.args.targetId;
    if (!deliveryId)
      return result(
        'unavailable',
        'Read this event’s deliveries, then select a published delivery ID to read its comments.',
      );
    const delivery = await ownedDelivery(deliveryId, context, options.signal);
    if (delivery.status !== 'published')
      return result(
        'unavailable',
        'Comments require a confirmed published post.',
      );
    const url =
      target?.kind === 'page' || target?.kind === 'comment'
        ? target.url
        : '/api/publish/' + deliveryId + '/comments?page=1';
    const page = await read<SocialCommentsResponse>(
      url,
      context,
      options.signal,
    );
    if (page.unavailable)
      return result('unavailable', short(page.unavailable, 1000));
    const next = new URL(url, 'https://local.invalid');
    if (page.nextPage) next.searchParams.set('page', String(page.nextPage));
    if (page.nextCursor) next.searchParams.set('cursor', page.nextCursor);
    const allComments = flattenComments(page.comments);
    const slice = boundedPage(
      target?.kind === 'comment'
        ? allComments.filter((comment) => comment.id === target.commentId)
        : allComments,
      target,
      context,
      section,
      url,
      page.nextPage ? next.pathname + next.search : null,
      { deliveryId },
    );
    const comments = slice.rows.map((comment) => ({
      targetId: rememberTarget(context, {
        kind: 'comment',
        deliveryId,
        commentId: comment.id,
        url,
      }),
      author: short(comment.author),
      textPreview: short(comment.body, 500),
      postedAt: comment.postedAt,
      likes: comment.likes,
      supportedActions: [
        comment.actions?.reply ? 'reply_comment' : '',
        comment.actions?.like && !comment.actions.liked ? 'like_comment' : '',
        comment.actions?.like && comment.actions.liked ? 'unlike_comment' : '',
        comment.actions?.hide && !comment.hidden ? 'hide_comment' : '',
        comment.actions?.remove ? 'delete_comment' : '',
      ].filter(Boolean),
    }));
    return result(
      'completed',
      'Owned post comments. Action targets are scoped to this event and post. Pinning is unsupported.',
      {
        scope: 'event',
        deliveryId,
        sandbox: delivery.sandbox,
        comments,
        partial: slice.partial,
        nextTargetId: slice.nextTargetId,
      },
    );
  }
  if (section === 'inbox') {
    if (
      target?.kind === 'conversation' ||
      (target?.kind === 'page' && target.conversationId && target.accountId)
    ) {
      const url =
        target.kind === 'page'
          ? target.url
          : '/api/social/inbox?' +
            new URLSearchParams({
              account: target.accountId,
              conversation: target.conversationId,
            });
      const thread = await read<InboxThread>(url, context, options.signal);
      if (
        thread.conversation.accountId !== target.accountId ||
        thread.conversation.id !== target.conversationId
      )
        throw new Error('Conversation identity changed. Read Inbox again.');
      const next = new URL(url, 'https://local.invalid');
      if (thread.nextCursor) next.searchParams.set('cursor', thread.nextCursor);
      const slice = boundedPage(
        [...thread.messages].reverse(),
        target,
        context,
        section,
        url,
        thread.nextCursor ? next.pathname + next.search : null,
        { accountId: target.accountId, conversationId: target.conversationId },
        10,
      );
      return result(
        'completed',
        'Account-level conversation; it is not linked exclusively to this event.',
        {
          scope: 'account',
          targetId: rememberTarget(context, {
            kind: 'conversation',
            accountId: thread.conversation.accountId,
            conversationId: thread.conversation.id,
          }),
          accountId: target.accountId,
          recipient: short(thread.conversation.name),
          sandbox: thread.conversation.sandbox,
          canReply: thread.canReply,
          replyUnavailable: short(thread.replyUnavailable),
          messages: slice.rows.map((message) => ({
            direction: message.direction,
            textPreview: short(message.text, 600),
            status: message.status,
            createdAt: message.createdAt,
          })),
          messageOrder: 'newest first',
          partial: slice.partial,
          nextTargetId: slice.nextTargetId,
        },
      );
    }
    let accountId =
      target?.kind === 'account' ||
      target?.kind === 'inbox-account' ||
      target?.kind === 'page'
        ? target.accountId
        : command.args.targetId;
    if (accountId && target?.kind !== 'page') {
      if (target?.kind === 'account') {
        const connected = await accountFor(accountId, context, options.signal);
        if (connected.provider !== 'zernio')
          throw new Error('This connection has no native messaging inbox.');
        accountId = connected.profileId;
      }
      const owned = await read<InboxList>(
        '/api/social/inbox?status=active',
        context,
        options.signal,
      );
      if (!owned.accounts.some((account) => account.id === accountId))
        throw new Error(
          'This owned account has no available messaging inbox. Read Inbox for its available accounts.',
        );
    }
    const url =
      target?.kind === 'page'
        ? target.url
        : '/api/social/inbox?' +
          new URLSearchParams({
            status: 'active',
            ...(accountId ? { account: accountId } : {}),
          });
    const page = await read<InboxList>(url, context, options.signal);
    const next = new URL(url, 'https://local.invalid');
    if (page.nextCursor) next.searchParams.set('cursor', page.nextCursor);
    const slice = boundedPage(
      page.conversations,
      target,
      context,
      section,
      url,
      page.nextCursor ? next.pathname + next.search : null,
      accountId ? { accountId } : {},
    );
    return result(
      'completed',
      'Account-level inbox, including conversations unrelated to this event. Use a returned targetId to read its thread before replying.',
      {
        scope: 'account',
        accounts: page.accounts.slice(0, 12).map((account) => ({
          id: account.id,
          targetId: rememberTarget(context, {
            kind: 'inbox-account',
            accountId: account.id,
          }),
          name: short(account.name),
          platform: account.platform,
          sandbox: account.sandbox,
        })),
        conversations: slice.rows.map((conversation) => ({
          targetId: rememberTarget(context, {
            kind: 'conversation',
            accountId: conversation.accountId,
            conversationId: conversation.id,
          }),
          accountId: conversation.accountId,
          name: short(conversation.name),
          preview: short(conversation.preview, 350),
          sandbox: conversation.sandbox,
          unread: conversation.unread,
        })),
        warnings: page.warnings
          .map((warning) => short(warning, 350))
          .slice(0, 5),
        partial: slice.partial,
        nextTargetId: slice.nextTargetId,
      },
    );
  }
  if (section === 'contacts') {
    if (target?.kind === 'contact') {
      const detail = await read<AudienceDetail>(
        '/api/social/audience?' +
          new URLSearchParams({
            kind: 'contacts',
            account: target.accountId,
            id: target.contactId,
            skip: '0',
          }),
        context,
        options.signal,
      );
      if (detail.item.id !== target.contactId)
        throw new Error('Contact identity changed. Read Contacts again.');
      return result(
        'completed',
        'Account-level contact. Use save_contact with JSON text containing only the exact fields to change.',
        {
          scope: 'account',
          targetId: command.args.targetId,
          name: short(detail.item.name),
          email: short(detail.item.email),
          notes: short(detail.item.notes, 1000),
          tags: detail.item.tags.slice(0, 20),
          subscribed: detail.item.subscribed,
          blocked: detail.item.blocked,
        },
      );
    }
    const accountId =
      target?.kind === 'account' || target?.kind === 'page'
        ? target.accountId
        : command.args.targetId;
    if (accountId && target?.kind !== 'page')
      await accountFor(accountId, context, options.signal);
    const url =
      target?.kind === 'page'
        ? target.url
        : '/api/social/audience?' +
          new URLSearchParams({
            kind: 'contacts',
            skip: '0',
            ...(accountId ? { account: accountId } : {}),
          });
    const page = await read<AudienceList>(url, context, options.signal);
    const account = page.accounts.find(
      (account) => account.id === page.accountId,
    );
    const next = new URL(url, 'https://local.invalid');
    if (page.nextSkip !== null)
      next.searchParams.set('skip', String(page.nextSkip));
    const slice = boundedPage(
      page.items,
      target,
      context,
      section,
      url,
      page.nextSkip !== null ? next.pathname + next.search : null,
      page.accountId ? { accountId: page.accountId } : {},
    );
    return result(
      'completed',
      'Contacts belong to the connected account, not exclusively to this event. save_contact text must be a JSON object of exact supplied fields; creation requires a name and never assumes subscription.',
      {
        scope: 'account',
        accountId: page.accountId,
        createTargetId: account
          ? rememberTarget(context, { kind: 'account', accountId: account.id })
          : null,
        contacts: account
          ? slice.rows.map((item) => ({
              targetId: rememberTarget(context, {
                kind: 'contact',
                accountId: account.id,
                contactId: item.id,
              }),
              name: short(item.name),
              email: short(item.email),
              subscribed: item.subscribed,
              blocked: item.blocked,
            }))
          : [],
        partial: slice.partial,
        nextTargetId: slice.nextTargetId,
      },
    );
  }
  return result('unavailable', 'This Monitoring section is not available.');
}

const contactFields = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    email: z.email().or(z.literal('')).optional(),
    company: z.string().max(200).optional(),
    notes: z.string().max(3000).optional(),
    tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    subscribed: z.boolean().optional(),
    identifier: z.string().max(200).optional(),
  })
  .strict();
async function prepareReview(
  command: Extract<MonitoringCommand, { tool: 'act_monitoring' }>,
  options: Options,
  context: MonitoringAdapterContext,
): Promise<Review> {
  const target = targetFor(context, command.args.targetId);
  if (!target)
    throw new Error(
      'Read the exact comment, conversation or contact in Monitoring before acting on it.',
    );
  let url = '',
    summary = '';
  let method: Review['method'] = 'POST';
  let payload: Review['payload'] = { requestId: command.operationId };
  let commentCheck: Review['commentCheck'];
  const text = command.args.text?.trim() ?? null;
  if (
    [
      'reply_comment',
      'like_comment',
      'unlike_comment',
      'hide_comment',
      'delete_comment',
    ].includes(command.args.action)
  ) {
    if (target.kind !== 'comment') throw new Error('Choose a comment target.');
    const delivery = await ownedDelivery(
      target.deliveryId,
      context,
      options.signal,
      true,
    );
    if (delivery.status !== 'published')
      throw new Error('Comments require a confirmed published post.');
    const page = await read<SocialCommentsResponse>(
      target.url,
      context,
      options.signal,
      true,
    );
    if (page.unavailable) throw new Error(page.unavailable);
    const comment = flattenComments(page.comments).find(
      (comment) => comment.id === target.commentId,
    );
    if (!comment?.actions)
      throw new Error('Actions are unavailable for this comment.');
    if (
      command.args.action === 'reply_comment' &&
      (!comment.actions.reply || !text?.trim() || text.length > 2000)
    )
      throw new Error(
        'A supported comment reply needs exact text of up to 2,000 characters.',
      );
    if (
      command.args.action === 'like_comment' &&
      (!comment.actions.like || comment.actions.liked)
    )
      throw new Error(
        comment.actions.liked
          ? 'This comment is already liked.'
          : 'Liking is unavailable for this comment.',
      );
    if (
      command.args.action === 'unlike_comment' &&
      (!comment.actions.like || !comment.actions.liked)
    )
      throw new Error(
        'Unlike requires a supported comment that is currently liked.',
      );
    if (
      command.args.action === 'hide_comment' &&
      (!comment.actions.hide || comment.hidden)
    )
      throw new Error(
        'Hiding is unavailable or this comment is already hidden.',
      );
    if (command.args.action === 'delete_comment' && !comment.actions.remove)
      throw new Error('Deleting is unavailable for this comment.');
    if (command.args.action !== 'reply_comment' && text)
      throw new Error('This comment action does not send text.');
    const action =
      command.args.action === 'reply_comment'
        ? 'reply'
        : command.args.action === 'like_comment'
          ? 'like'
          : command.args.action === 'unlike_comment'
            ? 'unlike'
            : command.args.action === 'hide_comment'
              ? 'hide'
              : 'delete';
    payload = {
      ...payload,
      token: comment.actions.token,
      action,
      ...(command.args.action === 'reply_comment' ? { message: text } : {}),
      ...(action === 'delete' ? { confirmed: true } : {}),
    };
    url = '/api/publish/' + target.deliveryId + '/comments';
    const consequence = {
      reply: 'Reply publicly',
      like: 'Like this comment',
      unlike: 'Remove your like from this comment',
      hide: 'Hide this comment from the public post',
      delete: 'Permanently delete this comment from the platform',
    }[action];
    summary = `${delivery.sandbox ? 'Sandbox: ' : ''}${consequence} as ${identity(delivery.account)} on ${JSON.stringify(short(delivery.designName || 'this event'))}'s post, ${JSON.stringify(short(delivery.caption, 180))}. Author: ${JSON.stringify(short(comment.author))}. Exact comment: ${JSON.stringify(comment.body)}.${action === 'reply' ? '\nExact reply:\n' + text : ''}`;
    commentCheck = {
      deliveryId: target.deliveryId,
      commentId: target.commentId,
      url: target.url,
      fingerprint: commentFingerprint(delivery, comment),
    };
  } else if (command.args.action === 'reply_message') {
    if (target.kind !== 'conversation')
      throw new Error('Choose a conversation target.');
    if (!text?.trim() || text.length > 4000)
      throw new Error('Write an exact reply of up to 4,000 characters.');
    const thread = await read<InboxThread>(
      '/api/social/inbox?' +
        new URLSearchParams({
          account: target.accountId,
          conversation: target.conversationId,
        }),
      context,
      options.signal,
      true,
    );
    if (
      thread.conversation.accountId !== target.accountId ||
      thread.conversation.id !== target.conversationId
    )
      throw new Error('Conversation identity changed. Read Inbox again.');
    if (!thread.canReply)
      throw new Error(
        thread.replyUnavailable ?? 'This conversation cannot receive a reply.',
      );
    url = '/api/social/inbox';
    payload = {
      ...payload,
      accountId: target.accountId,
      conversationId: target.conversationId,
      message: text,
    };
    summary = `${thread.conversation.sandbox ? 'Sandbox: ' : ''}Send a private account-level message to ${JSON.stringify(short(thread.conversation.name))} on ${thread.conversation.platform}, account ${target.accountId}, conversation ${target.conversationId}. This conversation can include other events.\nExact message:\n${text}`;
  } else if (
    command.args.action === 'save_contact' ||
    command.args.action === 'delete_contact'
  ) {
    if (
      target.kind !== 'contact' &&
      !(target.kind === 'account' && command.args.action === 'save_contact')
    )
      throw new Error(
        'Choose a contact target, or the Contacts createTargetId for a new contact.',
      );
    const account = await accountFor(target.accountId, context, options.signal);
    url = '/api/social/audience';
    if (target.kind === 'account') {
      const available = await read<AudienceList>(
        '/api/social/audience?' +
          new URLSearchParams({
            kind: 'contacts',
            skip: '0',
            account: account.id,
          }),
        context,
        options.signal,
        true,
      );
      if (
        available.accountId !== account.id ||
        !available.accounts.some((item) => item.id === account.id)
      )
        throw new Error('Contacts are unavailable for this connection.');
      const fields = contactFields.parse(JSON.parse(text ?? '{}'));
      if (!fields.name)
        throw new Error('A new contact requires an explicitly supplied name.');
      payload = {
        ...payload,
        accountId: account.id,
        kind: 'contacts',
        ...fields,
        subscribed: fields.subscribed === true,
      };
      summary = `Create an account-level contact in ${identity(account)}. Exact fields:\n${JSON.stringify({ ...fields, subscribed: fields.subscribed === true }, null, 2)}\nThis saves a contact; it sends no message.`;
    } else {
      const detail = await read<AudienceDetail>(
        '/api/social/audience?' +
          new URLSearchParams({
            kind: 'contacts',
            account: account.id,
            id: target.contactId,
            skip: '0',
          }),
        context,
        options.signal,
        true,
      );
      if (detail.item.id !== target.contactId)
        throw new Error('Contact identity changed. Read Contacts again.');
      method = 'PATCH';
      payload = {
        ...payload,
        accountId: account.id,
        kind: 'contacts',
        id: target.contactId,
        reviewHash: detail.reviewHash,
        confirmed: true,
        action: command.args.action === 'delete_contact' ? 'delete' : 'update',
      };
      if (command.args.action === 'delete_contact')
        summary = `Permanently delete contact ${JSON.stringify(short(detail.item.name))} (${short(detail.item.email) || target.contactId}) from ${identity(account)}. This account-level deletion affects all events using this contact. It sends no message.`;
      else {
        const changes = contactFields
          .omit({ email: true, company: true, identifier: true })
          .parse(JSON.parse(text ?? '{}'));
        if (!Object.keys(changes).length)
          throw new Error('Supply the exact contact fields to change as JSON.');
        payload.changes = changes;
        summary = `Update contact ${JSON.stringify(short(detail.item.name))} (${short(detail.item.email) || target.contactId}) in ${identity(account)}. Exact changes:\n${JSON.stringify(changes, null, 2)}\nThis account-level change affects all events using the contact; it sends no message.`;
      }
    }
  } else
    throw new Error(
      'Pinning comments is unsupported by the current connection.',
    );
  if (summary.length > 3900)
    throw new Error(
      'This action is too long for an exact Chat confirmation. Shorten it or use the native Monitoring editor.',
    );
  return {
    eventId: context.eventId,
    fingerprint: canonicalJson(command),
    summary,
    url,
    method,
    payload,
    createdAt: (context.now ?? Date.now)(),
    attempted: false,
    locked: false,
    commentCheck,
  };
}

function operationResult(
  operation: InboxOperation,
  requestId: string,
): StudioToolResult {
  if (operation.requestId !== requestId)
    throw new Error(
      'The operation receipt does not match the submitted action.',
    );
  const data = {
    requestId: operation.requestId,
    operationStatus: operation.status,
    error: short(operation.error, 1000),
  };
  if (operation.status === 'failed')
    return result(
      'failed',
      operation.error
        ? short(operation.error, 1500)
        : 'The operation failed. No automatic retry was performed.',
      data,
      [operation.requestId],
    );
  return result(
    'accepted',
    operation.status === 'accepted'
      ? 'The provider accepted the reviewed action. This is not proof of delivery, readership or public visibility.'
      : 'The reviewed action is still being checked. Do not resend an ambiguous action.',
    data,
    [operation.requestId],
  );
}

export async function executeMonitoringCommand(
  command: StudioCommand,
  options: Options,
  context: MonitoringAdapterContext,
): Promise<StudioToolResult> {
  let review: Review | undefined;
  let acquiredLock = false;
  try {
    assertScope(command, options, context);
    if (command.tool !== 'read_monitoring' && command.tool !== 'act_monitoring')
      return result('unavailable', 'This adapter handles Monitoring only.');
    if (command.tool === 'read_monitoring') {
      const output = await readMonitoring(command, options, context);
      assertScope(command, options, context);
      return output;
    }
    if (!uuid.test(command.operationId))
      throw new Error('This action requires a valid native operation ID.');
    if ((command.args.action as string) === 'pin_comment')
      return result(
        'unavailable',
        'Pinning comments is not supported by the current API.',
      );
    review = context.cache.peekState<Review>(reviewKey(command.operationId));
    if (review && review.fingerprint !== canonicalJson(command))
      throw new Error(
        'The reviewed action changed. Start a new review; the original operation ID cannot be reused for different content.',
      );
    if (!options.confirmed) {
      if (!review) {
        const key = reviewKey(command.operationId) + ':pending';
        let pending = context.cache.peekState<PendingReview>(key);
        if (pending && pending.fingerprint !== canonicalJson(command))
          throw new Error(
            'This operation ID is already reviewing different content.',
          );
        if (!pending) {
          pending = {
            fingerprint: canonicalJson(command),
            ready: prepareReview(command, options, context),
          };
          context.cache.rememberState(key, pending);
        }
        try {
          review = await pending.ready;
          assertScope(command, options, context);
          context.cache.rememberState(reviewKey(command.operationId), review);
        } finally {
          if (context.cache.peekState(key) === pending)
            context.cache.rememberState(key, null);
        }
      }
      return result('needs_confirmation', review.summary);
    }
    if (!review || review.eventId !== context.eventId)
      throw new Error(
        'Open the exact native review before confirming this action.',
      );
    if (review.locked)
      return result(
        'accepted',
        'This exact operation is already being submitted or checked. Do not send it again.',
        undefined,
        [command.operationId],
      );
    if (
      review.result &&
      (review.result.status === 'failed' || review.unverifiedReceipt)
    )
      return review.result;
    if (
      !review.attempted &&
      (context.now ?? Date.now)() - review.createdAt > 5 * 60_000
    )
      throw new Error(
        'The review expired. Read the target again and start a new action.',
      );
    review.locked = true;
    acquiredLock = true;
    const receiptUrl =
      '/api/social/operations/' + encodeURIComponent(command.operationId);
    if (review.attempted) {
      try {
        review.result = operationResult(
          await api<InboxOperation>(receiptUrl, { signal: options.signal }),
          command.operationId,
        );
        return review.result;
      } catch {
        return result(
          'accepted',
          'The previous submission is unconfirmed. Check Monitoring; this adapter will not resend it.',
          undefined,
          [command.operationId],
        );
      }
    }
    let receipt: InboxOperation | undefined;
    try {
      receipt = await api<InboxOperation>(receiptUrl, {
        signal: options.signal,
      });
    } catch (cause) {
      if ((cause as { status?: number }).status !== 404) throw cause;
    }
    assertScope(command, options, context);
    if (receipt) {
      if (receipt.requestId !== command.operationId)
        throw new Error('The operation receipt identity changed.');
      review.attempted = true;
      review.unverifiedReceipt = true;
      review.result = result(
        'accepted',
        'An operation already exists with this ID. This adapter did not submit it or verify that it matches this review. Check its native receipt; do not send it again.',
        { requestId: receipt.requestId, operationStatus: receipt.status },
        [command.operationId],
      );
      return review.result;
    }
    if (review.commentCheck) {
      const target = review.commentCheck;
      const delivery = await ownedDelivery(
        target.deliveryId,
        context,
        options.signal,
        true,
      );
      const page = await read<SocialCommentsResponse>(
        target.url,
        context,
        options.signal,
        true,
      );
      if (
        page.unavailable ||
        target.fingerprint !==
          commentFingerprint(
            delivery,
            flattenComments(page.comments).find(
              (comment) => comment.id === target.commentId,
            ),
          )
      )
        throw new Error(
          'The reviewed comment, account or supported action changed. Read it and review again.',
        );
      assertScope(command, options, context);
    }
    // Persist identity before dispatch. Once dispatch starts, Stop cannot imply undo.
    review.attempted = true;
    try {
      const operation = await socialWrite(
        review.url,
        review.payload,
        review.method,
        false,
      );
      context.cache.invalidatePrefix('/api/social/inbox');
      context.cache.invalidatePrefix('inbox-thread:');
      context.cache.invalidatePrefix('/api/social/audience');
      context.cache.invalidatePrefix('/api/publish/');
      context.cache.invalidatePrefix('comments:');
      review.result = operationResult(operation, command.operationId);
      return review.result;
    } catch (cause) {
      if ((cause as { safeToEdit?: boolean }).safeToEdit) {
        review.result = result(
          'failed',
          short((cause as Error).message, 1500),
          undefined,
          [command.operationId],
        );
        return review.result;
      }
      return result(
        'accepted',
        'The submission outcome is unconfirmed. The original operation ID is retained; check its receipt instead of sending again.',
        undefined,
        [command.operationId],
      );
    }
  } catch (cause) {
    if (options.signal.aborted)
      return review?.attempted
        ? result(
            'accepted',
            'Stopped checking. The submitted action may continue in the background.',
            undefined,
            [command.operationId],
          )
        : result('cancelled', 'Stopped before submitting a Monitoring action.');
    return result(
      'failed',
      short((cause as Error).message, 2000) ||
        'Monitoring could not complete this request.',
    );
  } finally {
    if (review && acquiredLock) review.locked = false;
  }
}

export function createMonitoringAgentAdapter(
  context: MonitoringAdapterContext,
) {
  return {
    execute: (command: StudioCommand, options: Options) =>
      executeMonitoringCommand(command, options, context),
  };
}
