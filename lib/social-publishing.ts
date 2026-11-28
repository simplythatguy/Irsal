import { z } from 'zod';
import { signCommentGrant, verifyCommentGrant } from './social-comment-token';
import { executeSocialOperation } from './zernio-operation';
import { validateZernioDestination } from './zernio-destinations';
import {
  zernioPostRequest,
  createZernioPost,
  readZernioPost,
  unpublishZernioPost,
  cancelZernioPost,
  zernioPostStats,
  retryZernioPost,
} from './zernio-publishing';
import { zernio, ZernioError } from './zernio';
import {
  whatsappShareRequest,
  createWhatsAppShare,
  readWhatsAppShare,
  validateWhatsAppShare,
} from './zernio-whatsapp-share';
import { ApiError, database, runtimeEnv } from './server';
import { requestUser } from './request-user';
import { campaignSchema } from './validation';
import { eventFingerprint } from './event-content';
import { canvasesFor } from './canvases';
import {
  eventPagePath,
  newPostLinkToken,
  postText,
  trackedPostLink,
} from './social-post-links';
import {
  listSocialAccounts,
  mapSocial,
  postproxy,
  PostproxyError,
  publishingConfigured,
  safeProviderMessage,
  socialSandbox,
} from './social';
import { sha256, signedMediaUrl, verifiedSocialMedia } from './social-media';
import {
  canCancelDelivery,
  canonicalJson,
  numericMetrics,
  object,
  objects,
  platformResult,
  preserveDeliveryState,
  providerDeliveryState,
  socialComments,
} from './social-state';
import {
  metricAvailability,
  providerOptions,
  providerPlatform,
  publishRequestSchema,
  scheduleIssues,
  supportsCaption,
  supportsPostDeletion,
  commentsUnavailable,
  targetIssues,
  type DeliveryStatus,
  type MetricRecord,
  type PublishRequest,
  type PublishTarget,
  type SocialAccount,
  type SocialAnalyticsPost,
  type SocialBatch,
  type SocialDelivery,
  type SocialDeliveryAction,
  type SocialCommentsResponse,
} from './social-contract';

type Payload = PublishTarget & {
  account: SocialAccount;
  label: string;
  origin: string;
  /** `link` with this delivery's own token, fixed when the receipt is created. */
  trackedLink?: string;
};
type DeliveryRow = {
  id: string;
  batch_id: string;
  owner_id: string;
  payload: Payload;
  status: DeliveryStatus;
  scheduled_at: string | null;
  provider_post_id: string | null;
  provider_request: Record<string, unknown> | null;
  idempotency_key: string;
  first_attempt_at: string | null;
  lease_token: string | null;
  attempts: number;
  next_attempt_at: string;
  error: string | null;
  permalink: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  design_id: string | null;
  design_name: string;
  campaign_name: string | null;
  sandbox: boolean;
  retry_request_id: string | null;
  retry_submitted_at: string | null;
  cancel_requested_at: string | null;
  attempt_history: unknown[];
  stats_synced_at: string | null;
  last_synced_at: string | null;
  hidden_at: string | null;
  attention_dismissed_at: string | null;
  deletion_source: 'platform' | 'user' | null;
  delete_request_id: string | null;
  delete_requested_at: string | null;
  delete_submitted_at: string | null;
};
/**
 * Guests whose registration or order arrived through a post's own link.
 * Attribution is resolved once at registration, against the same event.
 */
const postGuestCounts = `SELECT l.delivery_id,COALESCE(sum(g.party_size) FILTER(WHERE g.status='going'),0)::integer AS going,COALESCE(sum(g.checked_in_count),0)::integer AS checked_in
  FROM social_post_links l
  JOIN event_guests g ON g.event_id=l.event_id AND g.owner_id=l.owner_id
  LEFT JOIN event_orders o ON o.id=g.order_id AND o.event_id=g.event_id AND o.owner_id=g.owner_id
  WHERE l.owner_id=? AND COALESCE(o.post_link,g.post_link)=l.token`;
const selection = `SELECT d.*,b.design_id,b.design_name,b.campaign_name,b.sandbox FROM social_deliveries d JOIN social_batches b ON b.id=d.batch_id AND b.owner_id=d.owner_id`;
const iso = (value: string | null) =>
  value ? new Date(value).toISOString() : null;
function delivery(row: DeliveryRow): SocialDelivery {
  return {
    id: row.id,
    batchId: row.batch_id,
    designId: row.design_id,
    designName: row.design_name,
    campaignName: row.campaign_name,
    label: row.payload.label,
    account: row.payload.account,
    format: row.payload.format,
    caption: row.payload.caption,
    link: row.payload.trackedLink ?? null,
    media: row.payload.media,
    options: row.payload.options,
    status: row.status,
    scheduledAt: iso(row.scheduled_at),
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
    publishedAt: iso(row.published_at),
    permalink: row.permalink,
    error: row.error,
    sandbox: row.sandbox,
    canRetry:
      row.status === 'failed' &&
      !row.published_at &&
      row.attempt_history.length < 5,
    canDelete:
      row.status === 'published' &&
      !!row.provider_post_id &&
      supportsPostDeletion(
        row.payload.account.platform,
        row.payload.account.provider,
      ),
    canHide: row.status === 'deleted',
    hiddenAt: iso(row.hidden_at),
    attentionDismissedAt: iso(row.attention_dismissed_at),
    deletionSource: row.deletion_source,
    lastCheckedAt: iso(row.last_synced_at),
    canCancel: canCancelDelivery(
      { status: row.status, scheduledAt: iso(row.scheduled_at) },
      !!row.first_attempt_at,
    ),
  };
}
async function batchByRequest(requestId: string) {
  return database()
    .prepare(
      'SELECT id,request_hash FROM social_batches WHERE owner_id=? AND request_id=?',
    )
    .bind(requestUser().id, requestId)
    .first<{ id: string; request_hash: string }>();
}
export async function readSocialBatch(id: string): Promise<SocialBatch> {
  const owner = requestUser().id;
  const batch = await database()
    .prepare(
      'SELECT id,request_id,created_at FROM social_batches WHERE id=? AND owner_id=?',
    )
    .bind(id, owner)
    .first<{ id: string; request_id: string; created_at: string }>();
  if (!batch) throw new ApiError('Publishing batch not found.', 404);
  const rows = await database()
    .prepare(
      selection +
        ' WHERE d.batch_id=? AND d.owner_id=? ORDER BY d.scheduled_at NULLS FIRST,d.created_at,d.id',
    )
    .bind(id, owner)
    .all<DeliveryRow>();
  return {
    id,
    requestId: batch.request_id,
    createdAt: iso(batch.created_at)!,
    deliveries: rows.results.map(delivery),
  };
}

/** Exact read-only preflight shared by native review and durable receipt creation. */
async function validatePublishingInput(input: PublishRequest, origin: string) {
  const owner = requestUser().id,
    db = database();
  const sourceRow = await db
    .prepare(`SELECT r.payload FROM revisions r JOIN campaigns c ON c.id=r.campaign_id
    WHERE c.id=? AND c.owner_id=? AND c.revision=? AND r.revision=?`)
    .bind(input.designId, owner, input.sourceRevision, input.sourceRevision)
    .first<{ payload: unknown }>();
  if (!sourceRow)
    throw new ApiError(
      'Save and reopen the latest version of this design before sharing.',
      409,
    );
  const source = campaignSchema.parse(sourceRow.payload);
  const errors = scheduleIssues(input.schedules);
  if (input.targets.some((t) => t.link !== undefined)) {
    const page = await db
      .prepare(
        'SELECT state,slug,public_slug FROM event_registrations WHERE event_id=? AND owner_id=?',
      )
      .bind(input.designId, owner)
      .first<{ state: string; slug: string; public_slug: string | null }>();
    const path = page
      ? eventPagePath({ ...page, publicSlug: page.public_slug })
      : null;
    const link = path ? origin + path : null;
    if (input.targets.some((t) => t.link !== undefined && t.link !== link))
      throw new ApiError(
        'The event page link changed. Review this post again.',
        409,
      );
  }
  if (
    new Set(input.targets.map((t) => t.id)).size !== input.targets.length ||
    new Set(input.schedules.map((s) => s.id)).size !== input.schedules.length
  )
    errors.push('Each destination and occurrence needs a unique ID.');
  if (
    new Set(
      input.targets.map(
        (t) => `${t.accountId}:${t.format}:${t.options.postType ?? t.format}`,
      ),
    ).size !== input.targets.length
  )
    errors.push('Choose each account and format once per send.');
  const allMedia = [
    ...new Map(
      input.targets.flatMap((t) => t.media).map((m) => [m.id, m]),
    ).values(),
  ];
  if (allMedia.length > 24)
    errors.push('Choose up to 24 media items for one batch.');
  if (errors.length) throw new ApiError(errors.join(' '));
  const accounts = (await listSocialAccounts(false)).accounts;
  const basis = eventFingerprint(source),
    canvases = canvasesFor(source),
    sandbox = socialSandbox();
  await mapSocial(allMedia, async (media) => {
    await verifiedSocialMedia(media);
    if (media.canvasId) {
      const canvas = canvases.find((c) => c.id === media.canvasId);
      if (
        !canvas ||
        media.sourceFingerprint !==
          (await sha256(
            canonicalJson({ document: canvas.document, format: canvas.format }),
          ))
      )
        throw new ApiError(
          'A selected poster changed. Prepare its latest version before publishing.',
          409,
        );
    }
  });
  const destinations: {
    id: string;
    name: string;
    destination?: { id: string; name: string };
  }[] = [];
  await mapSocial(input.targets, async (target) => {
    const account = accounts.find((a) => a.id === target.accountId);
    if (account) {
      const destination = await validateZernioDestination(
        target,
        account,
        Math.max(
          Date.now(),
          ...input.schedules.map((s) => (s.at ? Date.parse(s.at) : Date.now())),
        ),
      );
      destinations.push({
        id: target.id,
        name: account.name,
        ...(destination ? { destination } : {}),
      });
    }
  });
  for (const occurrence of input.schedules)
    for (const target of input.targets) {
      const account = accounts.find((a) => a.id === target.accountId);
      if (!account)
        throw new ApiError(
          'A selected account is no longer connected. Refresh your accounts.',
          409,
        );
      const override = supportsCaption(target.format)
        ? occurrence.captions?.[target.id]
        : undefined;
      const effective = {
        ...target,
        ...(override
          ? { caption: override.text, captionBasis: override.basis }
          : {}),
      };
      if (supportsCaption(effective.format) && effective.captionBasis !== basis)
        throw new ApiError(
          `Review the ${account.name} caption against the latest event details.`,
          409,
        );
      const issues = targetIssues(effective, account, sandbox);
      if (issues.length)
        throw new ApiError(`${account.name}: ${issues.join(' ')}`);
    }
  return { accounts, basis, sandbox, destinations };
}

export async function reviewPublishing(raw: PublishRequest, origin: string) {
  if (!publishingConfigured())
    throw new ApiError('Publishing needs setup.', 503);
  const input = publishRequestSchema.parse(raw);
  const { destinations } = await validatePublishingInput(input, origin);
  return { valid: true as const, destinations };
}

/** One transaction saves every destination before the first queue message. */
export async function enqueuePublishing(raw: PublishRequest, origin: string) {
  if (!publishingConfigured())
    throw new ApiError(
      'Publishing needs setup. You can still copy or download your work.',
      503,
    );
  const input = publishRequestSchema.parse(raw),
    owner = requestUser().id,
    db = database();
  const hash = await sha256(canonicalJson(input));
  const prior = await batchByRequest(input.requestId);
  if (prior) {
    if (prior.request_hash !== hash)
      throw new ApiError(
        'This send request already contains different content. Review the existing delivery before sending again.',
        409,
      );
    await dispatchSocialJobs(owner);
    return readSocialBatch(prior.id);
  }
  const { accounts, basis, sandbox } = await validatePublishingInput(
    input,
    origin,
  );
  const batchId = crypto.randomUUID(),
    statements = [
      db
        .prepare(`INSERT INTO social_batches
    (id,owner_id,request_id,request_hash,design_id,source_revision,design_name,campaign_name,request_payload,sandbox)
    SELECT ?,?,?,?,?,?,c.name,g.name,?::jsonb,? FROM campaigns c LEFT JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id
    WHERE c.id=? AND c.owner_id=? AND c.revision=? ON CONFLICT(owner_id,request_id) DO NOTHING`)
        .bind(
          batchId,
          owner,
          input.requestId,
          hash,
          input.designId,
          input.sourceRevision,
          JSON.stringify(input),
          sandbox,
          input.designId,
          owner,
          input.sourceRevision,
        ),
    ];
  const ids: string[] = [];
  for (const occurrence of input.schedules)
    for (const target of input.targets) {
      const account = accounts.find((a) => a.id === target.accountId);
      if (!account)
        throw new ApiError(
          'A selected account is no longer connected. Refresh your accounts.',
          409,
        );
      const override = supportsCaption(target.format)
        ? occurrence.captions?.[target.id]
        : undefined;
      const effective = {
        ...target,
        ...(override
          ? { caption: override.text, captionBasis: override.basis }
          : {}),
      };
      if (supportsCaption(effective.format) && effective.captionBasis !== basis)
        throw new ApiError(
          `Review the ${account.name} caption against the latest event details.`,
          409,
        );
      const issues = targetIssues(effective, account, sandbox);
      if (issues.length)
        throw new ApiError(`${account.name}: ${issues.join(' ')}`);
      const id = crypto.randomUUID();
      ids.push(id);
      const token = effective.link ? newPostLinkToken() : null;
      const payload: Payload = {
        ...effective,
        account,
        label: occurrence.label,
        origin,
        ...(effective.link && token
          ? { trackedLink: trackedPostLink(effective.link, token) }
          : {}),
      };
      statements.push(
        db
          .prepare(`INSERT INTO social_deliveries(id,batch_id,owner_id,payload,scheduled_at,idempotency_key,status,next_attempt_at)
      SELECT ?,id,owner_id,?::jsonb,?::timestamptz,?,?,COALESCE(?::timestamptz,now()) FROM social_batches WHERE id=? AND owner_id=?`)
          .bind(
            id,
            JSON.stringify(payload),
            occurrence.at,
            `irsal-post-${id}`,
            account.provider === 'zernio' && occurrence.at
              ? 'scheduled'
              : 'queued',
            account.provider === 'zernio' ? occurrence.at : null,
            batchId,
            owner,
          ),
      );
      if (token)
        statements.push(
          db
            .prepare(
              'INSERT INTO social_post_links(token,delivery_id,owner_id,event_id) SELECT ?,id,owner_id,? FROM social_deliveries WHERE id=? AND owner_id=?',
            )
            .bind(token, input.designId, id, owner),
        );
    }
  await db.batch(statements);
  const saved = await batchByRequest(input.requestId);
  if (!saved)
    throw new ApiError(
      'This design changed before publishing was queued. Save it and review again.',
      409,
    );
  if (saved.request_hash !== hash)
    throw new ApiError(
      'This request was already sent with different content.',
      409,
    );
  await mapSocial(ids, (id) =>
    runtimeEnv()
      .PUBLISH_QUEUE!.send({ id, kind: 'publish' })
      .catch(() => {}),
  );
  return readSocialBatch(saved.id);
}

/** Durable outbox also recovers a queue-send failure or an exhausted delivery. */
export async function dispatchSocialJobs(owner?: string) {
  if (!runtimeEnv().PUBLISH_QUEUE) return;
  const rows = await database()
    .prepare(`SELECT d.id FROM social_deliveries d JOIN studio_users u ON u.id=d.owner_id AND u.enabled=1
    WHERE d.hidden_at IS NULL AND d.status IN ('queued','submitting','unconfirmed','scheduled','publishing','retrying','cancelling','deleting','published')
    AND d.next_attempt_at<=now() AND (d.lease_until IS NULL OR d.lease_until<now()) ${owner ? 'AND d.owner_id=?' : ''}
    ORDER BY d.next_attempt_at LIMIT 40`)
    .bind(...(owner ? [owner] : []))
    .all<{ id: string }>();
  await mapSocial(rows.results, (row) =>
    runtimeEnv()
      .PUBLISH_QUEUE!.send({ id: row.id, kind: 'sync' })
      .catch(() => {}),
  );
}
async function ownedRow(id: string) {
  const row = await database()
    .prepare(selection + ' WHERE d.id=? AND d.owner_id=?')
    .bind(id, requestUser().id)
    .first<DeliveryRow>();
  if (!row) throw new ApiError('Post not found.', 404);
  return row;
}
async function providerRead(row: DeliveryRow) {
  if (
    row.payload.account.provider === 'zernio' &&
    row.payload.account.platform === 'whatsapp'
  )
    return readWhatsAppShare(
      row.provider_post_id!,
      row.payload.account,
      row.payload.options.conversationId!,
    );
  if (row.payload.account.provider === 'zernio')
    return readZernioPost(row.provider_post_id!, row.payload.account);
  const post = await postproxy(
    `posts/${encodeURIComponent(row.provider_post_id!)}?profile_group_id=${encodeURIComponent(row.payload.account.groupId)}`,
  );
  if (
    post.id !== row.provider_post_id ||
    (post.profile_group_id !== undefined &&
      post.profile_group_id !== row.payload.account.groupId) ||
    !platformResult(post, row.payload.account)
  )
    throw new PostproxyError(
      'The service has not confirmed this destination yet. Irsal will keep checking.',
      0,
    );
  return post;
}
async function saveProviderState(
  row: DeliveryRow,
  post: Record<string, unknown>,
  lease: string,
) {
  const parsed = providerDeliveryState(
    post,
    row.payload.account,
    iso(row.scheduled_at),
  );
  // A failed deletion is never a failed publication that can be republished.
  const deletionFailed =
    row.status === 'deleting' &&
    (parsed.status === 'failed' ||
      (parsed.status === 'published' &&
        !!platformResult(post, row.payload.account)?.error));
  const status = deletionFailed
    ? 'published'
    : preserveDeliveryState(row.status, parsed.status);
  const error = deletionFailed
    ? 'The platform could not delete this post. Check the post and try deleting it again.'
    : parsed.error
      ? safeProviderMessage(parsed.error)
      : null;
  await database()
    .prepare(`UPDATE social_deliveries SET provider_post_id=?,status=?,error=?,permalink=CASE WHEN ?='deleted' THEN NULL ELSE COALESCE(?,permalink) END,
    deletion_source=CASE WHEN ?='deleted' THEN 'platform' ELSE deletion_source END,
    published_at=COALESCE(published_at,?::timestamptz),last_synced_at=now(),updated_at=now(),
    next_attempt_at=CASE WHEN ?='scheduled' AND scheduled_at>now() THEN scheduled_at
      WHEN ?='published' THEN now()+interval '5 minutes'
      WHEN ?='deleting' AND delete_requested_at<now()-interval '5 minutes' THEN now()+interval '5 minutes'
      ELSE now()+interval '30 seconds' END,
    lease_token=NULL,lease_until=NULL WHERE id=? AND owner_id=? AND lease_token=?`)
    .bind(
      String(post.id),
      status,
      error,
      status,
      parsed.permalink,
      status,
      parsed.publishedAt ||
        (status === 'published' ? new Date().toISOString() : null),
      status,
      status,
      status,
      row.id,
      row.owner_id,
      lease,
    )
    .run();
}
async function storeStats(row: DeliveryRow) {
  if (row.payload.account.platform === 'whatsapp') return;
  if (!row.provider_post_id) return;
  if (
    row.payload.account.provider !== 'zernio' &&
    metricAvailability(
      row.payload.account.platform,
      row.payload.format,
      row.payload.account,
    )
  ) {
    await database()
      .prepare(
        'UPDATE social_deliveries SET stats_synced_at=now() WHERE id=? AND owner_id=?',
      )
      .bind(row.id, row.owner_id)
      .run();
    return;
  }
  const query = new URLSearchParams({
    post_ids: row.provider_post_id,
    profiles: row.payload.account.profileId,
    profile_group_id: row.payload.account.groupId,
  });
  const response =
    row.payload.account.provider === 'zernio'
      ? {}
      : await postproxy(`posts/stats?${query}`);
  const post = object(object(response.data)[row.provider_post_id]);
  const platform = objects(post.platforms).find(
    (p) =>
      p.profile_id === row.payload.account.profileId &&
      p.platform === providerPlatform(row.payload.account.platform),
  );
  const records =
    row.payload.account.provider === 'zernio'
      ? await zernioPostStats(row.provider_post_id, row.payload.account)
      : objects(platform?.records).slice(-2000);
  const db = database(),
    statements = [];
  for (const record of records) {
    if (
      typeof record.recorded_at !== 'string' ||
      !Number.isFinite(Date.parse(record.recorded_at)) ||
      Date.parse(record.recorded_at) > Date.now() + 300_000
    )
      continue;
    const metrics = numericMetrics(record.stats);
    if (!Object.keys(metrics).length) continue;
    statements.push(
      db
        .prepare(`INSERT INTO social_stats(delivery_id,owner_id,recorded_at,metrics,raw_stats) VALUES(?,?,?::timestamptz,?::jsonb,?::jsonb)
      ON CONFLICT(delivery_id,recorded_at) DO UPDATE SET metrics=EXCLUDED.metrics,raw_stats=EXCLUDED.raw_stats`)
        .bind(
          row.id,
          row.owner_id,
          record.recorded_at,
          JSON.stringify(metrics),
          JSON.stringify(numericMetrics(record.raw_stats)),
        ),
    );
  }
  for (let i = 0; i < statements.length; i += 100)
    await db.batch(statements.slice(i, i + 100));
  await db
    .prepare(
      'UPDATE social_deliveries SET stats_synced_at=now() WHERE id=? AND owner_id=?',
    )
    .bind(row.id, row.owner_id)
    .run();
}

/** A consumer may replay only the exact persisted request, within the provider's 24-hour idempotency window. */
export async function processSocialDelivery(id: string) {
  const db = database(),
    lease = crypto.randomUUID();
  const claimed = await db
    .prepare(`UPDATE social_deliveries d SET lease_token=?,lease_until=now()+interval '2 minutes',attempts=attempts+1
    WHERE d.id=? AND (d.lease_until IS NULL OR d.lease_until<now()) AND d.status NOT IN ('cancelled','deleted') AND d.hidden_at IS NULL
    AND (d.next_attempt_at<=now() OR d.status='cancelling')
    AND EXISTS(SELECT 1 FROM studio_users u WHERE u.id=d.owner_id AND u.enabled=1) RETURNING d.id`)
    .bind(lease, id)
    .first();
  if (!claimed) {
    const scheduled = await db
      .prepare(`SELECT d.next_attempt_at::text FROM social_deliveries d
      JOIN studio_users u ON u.id=d.owner_id AND u.enabled=1
      WHERE d.id=? AND d.status='scheduled' AND d.first_attempt_at IS NULL
      AND d.payload#>>'{account,provider}'='zernio' AND d.next_attempt_at>now()`)
      .bind(id)
      .first<{ next_attempt_at: string }>();
    if (scheduled)
      await runtimeEnv().PUBLISH_QUEUE?.send(
        { id, kind: 'publish' },
        {
          delaySeconds: Math.max(
            1,
            Math.min(
              43200,
              Math.ceil(
                (Date.parse(scheduled.next_attempt_at) - Date.now()) / 1000,
              ),
            ),
          ),
        },
      );
    return;
  }
  const row = await db
    .prepare(selection + ' WHERE d.id=? AND d.lease_token=?')
    .bind(id, lease)
    .first<DeliveryRow>();
  if (!row) return;
  try {
    if (row.status === 'failed' && !row.provider_post_id) return;
    if (row.provider_post_id) {
      if (
        row.payload.account.provider === 'zernio' &&
        row.payload.account.platform !== 'whatsapp' &&
        row.status === 'retrying' &&
        row.retry_request_id &&
        !row.retry_submitted_at
      ) {
        const started = await db
          .prepare(`UPDATE social_deliveries SET retry_submitted_at=now()
          WHERE id=? AND lease_token=? AND retry_submitted_at IS NULL RETURNING id`)
          .bind(id, lease)
          .first();
        if (!started) return;
        const retried = await retryZernioPost(
          row.provider_post_id,
          row.payload.account,
          `irsal-retry-${id}-${row.retry_request_id}`,
        );
        await saveProviderState(row, retried, lease);
        return;
      }
      const post = await providerRead(row);
      if (row.status === 'deleting' && row.delete_requested_at) {
        const normalized = providerDeliveryState(
          post,
          row.payload.account,
          iso(row.scheduled_at),
        );
        if (normalized.status === 'published' && !row.delete_submitted_at) {
          // Persist the attempt before the network call. An ambiguous response is
          // reconciled by reads only, even after a consumer crash or queue replay.
          const started = await db
            .prepare(`UPDATE social_deliveries SET delete_submitted_at=now()
            WHERE id=? AND owner_id=? AND lease_token=? AND status='deleting' AND delete_submitted_at IS NULL RETURNING id`)
            .bind(id, row.owner_id, lease)
            .first();
          if (!started) return;
          let accepted: Record<string, unknown>;
          try {
            accepted =
              row.payload.account.provider === 'zernio'
                ? await unpublishZernioPost(
                    row.provider_post_id,
                    row.payload.account,
                    `irsal-delete-${id}-${row.delete_request_id}`,
                  )
                : await postproxy(
                    `posts/${encodeURIComponent(row.provider_post_id)}/delete_on_platform`,
                    {
                      method: 'POST',
                      headers: {
                        'Idempotency-Key': `irsal-delete-${id}-${row.delete_request_id}`,
                      },
                      body: canonicalJson({
                        profile_id: row.payload.account.profileId,
                        profile_group_id: row.payload.account.groupId,
                      }),
                    },
                  );
          } catch (error) {
            if (error instanceof PostproxyError && !error.retryable) {
              await db
                .prepare(`UPDATE social_deliveries SET status='published',error=?,next_attempt_at=now()+interval '5 minutes',updated_at=now()
                WHERE id=? AND lease_token=?`)
                .bind(
                  `Deletion was not accepted. ${safeProviderMessage(error.message)}`,
                  id,
                  lease,
                )
                .run();
              return;
            }
            throw error;
          }
          if (
            accepted.success !== true ||
            !objects(accepted.deleting).some(
              (entry) =>
                entry.platform ===
                providerPlatform(row.payload.account.platform),
            )
          )
            throw new PostproxyError(
              'Deletion has not been confirmed. Irsal will keep checking the post.',
              0,
            );
          await saveProviderState(
            row,
            {
              ...post,
              platforms: objects(post.platforms).map((target) =>
                target === platformResult(post, row.payload.account)
                  ? { ...target, status: 'pending_deletion' }
                  : target,
              ),
            },
            lease,
          );
          return;
        }
      }
      if (row.status === 'cancelling') {
        const normalized = providerDeliveryState(
          post,
          row.payload.account,
          iso(row.scheduled_at),
        );
        if (
          normalized.status === 'scheduled' &&
          row.scheduled_at &&
          Date.parse(row.scheduled_at) > Date.now() + 60_000
        ) {
          if (row.payload.account.provider === 'zernio') {
            await cancelZernioPost(
              row.provider_post_id,
              row.payload.account,
              `irsal-cancel-${row.id}`,
            );
            await db
              .prepare(
                "UPDATE social_deliveries SET status='unconfirmed',error='The provider removed the schedule. Check the destination before sending again.',next_attempt_at=now()+interval '1 day',updated_at=now() WHERE id=? AND lease_token=?",
              )
              .bind(id, lease)
              .run();
            return;
          }
          await postproxy(
            `posts/${encodeURIComponent(row.provider_post_id)}?profile_group_id=${encodeURIComponent(row.payload.account.groupId)}`,
            {
              method: 'DELETE',
              headers: { 'Idempotency-Key': `irsal-cancel-${row.id}` },
            },
          );
          await db
            .prepare(
              "UPDATE social_deliveries SET status='cancelled',error=NULL,updated_at=now() WHERE id=? AND lease_token=?",
            )
            .bind(id, lease)
            .run();
          return;
        }
        await saveProviderState(row, post, lease);
        await db
          .prepare(
            "UPDATE social_deliveries SET error='Publishing had already started before cancellation could finish. Check the destination status.' WHERE id=? AND status NOT IN ('cancelled','deleted')",
          )
          .bind(id)
          .run();
        return;
      }
      await saveProviderState(row, post, lease);
      if (
        row.status !== 'deleting' &&
        platformResult(post, row.payload.account)?.status === 'published' &&
        (!row.stats_synced_at ||
          Date.now() - Date.parse(row.stats_synced_at) > 300_000)
      )
        await storeStats(row).catch(() => {});
      return;
    }
    if (row.payload.account.platform === 'whatsapp' && row.first_attempt_at) {
      // Message idempotency stores successful responses only. A crashed/ambiguous
      // first attempt MUST NOT be replayed, even inside the posts' 23-hour window.
      await db
        .prepare(
          "UPDATE social_deliveries SET status='unconfirmed',error='Message delivery is unconfirmed. Check the conversation before sending again.',next_attempt_at=now()+interval '1 day',updated_at=now() WHERE id=? AND lease_token=?",
        )
        .bind(id, lease)
        .run();
      return;
    }
    if (
      row.first_attempt_at &&
      Date.now() - Date.parse(row.first_attempt_at) > 23 * 3600_000
    ) {
      await db
        .prepare(
          "UPDATE social_deliveries SET status='unconfirmed',error='Delivery is still unconfirmed. Check the connected platform before sending again; automatic resending has stopped to avoid a duplicate.',next_attempt_at=now()+interval '1 day',updated_at=now() WHERE id=? AND lease_token=?",
        )
        .bind(id, lease)
        .run();
      return;
    }
    let request = row.provider_request;
    if (!request && row.payload.trackedLink) {
      // A scheduled post must not send its reviewed link to a page that has
      // since been unpublished, archived or deleted.
      const page = row.design_id
        ? await db
            .prepare(
              "SELECT 1 AS live FROM event_registrations r JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id WHERE r.event_id=? AND r.owner_id=? AND r.state<>'draft' AND r.snapshot IS NOT NULL AND COALESCE((c.payload->>'archived')::boolean,false)=false",
            )
            .bind(row.design_id, row.owner_id)
            .first()
        : null;
      if (!page) {
        await db
          .prepare(
            "UPDATE social_deliveries SET status='failed',error='The event page is no longer public, so this post was not sent. Publish the page, then retry.',updated_at=now() WHERE id=? AND lease_token=?",
          )
          .bind(id, lease)
          .run();
        return;
      }
    }
    if (!request) {
      const expires =
        Math.floor(
          Math.max(
            Date.now(),
            row.scheduled_at ? Date.parse(row.scheduled_at) : 0,
          ) / 1000,
        ) +
        2 * 86400;
      const media = await Promise.all(
        row.payload.media.map((m) =>
          signedMediaUrl(row.payload.origin, row.id, m.id, expires),
        ),
      );
      if (row.payload.account.platform === 'whatsapp')
        await validateWhatsAppShare(
          row.payload.account,
          row.payload.options.conversationId!,
        );
      const posted = {
        ...row.payload,
        caption: postText(row.payload.caption, row.payload.trackedLink),
      };
      request =
        row.payload.account.provider === 'zernio'
          ? row.payload.account.platform === 'whatsapp'
            ? whatsappShareRequest(posted, row.payload.account, media)
            : zernioPostRequest(posted, row.payload.account, media, null)
          : {
              post: {
                body: posted.caption,
                ...(row.scheduled_at
                  ? { scheduled_at: iso(row.scheduled_at) }
                  : {}),
              },
              profiles: [row.payload.account.profileId],
              profile_group_id: row.payload.account.groupId,
              media,
              platforms: {
                [providerPlatform(row.payload.account.platform)]:
                  providerOptions(row.payload, row.payload.account),
              },
            };
      const persisted = await db
        .prepare(`UPDATE social_deliveries SET provider_request=?::jsonb,first_attempt_at=COALESCE(first_attempt_at,now()),status='submitting',updated_at=now()
        WHERE id=? AND lease_token=? AND status IN ('queued','scheduled','submitting','unconfirmed') RETURNING id`)
        .bind(JSON.stringify(request), id, lease)
        .first();
      if (!persisted) return;
    } else
      await db
        .prepare(
          "UPDATE social_deliveries SET status='submitting',updated_at=now() WHERE id=? AND lease_token=?",
        )
        .bind(id, lease)
        .run();
    let post: Record<string, unknown>;
    try {
      post =
        row.payload.account.provider === 'zernio'
          ? row.payload.account.platform === 'whatsapp'
            ? await createWhatsAppShare(
                request,
                row.payload.account,
                row.idempotency_key,
              )
            : await createZernioPost(
                request,
                row.payload.account,
                row.idempotency_key,
              )
          : await postproxy('posts', {
              method: 'POST',
              headers: { 'Idempotency-Key': row.idempotency_key },
              body: canonicalJson(request),
            });
    } catch (error) {
      if (!(error instanceof PostproxyError) || !error.duplicateId) throw error;
      const candidate = await postproxy(
        `posts/${encodeURIComponent(error.duplicateId)}?profile_group_id=${encodeURIComponent(row.payload.account.groupId)}`,
      );
      const urls = objects(candidate.media).map((m) => m.source_url);
      if (
        !platformResult(candidate, row.payload.account) ||
        candidate.body !==
          postText(row.payload.caption, row.payload.trackedLink) ||
        canonicalJson(urls) !== canonicalJson(request.media)
      )
        throw new PostproxyError(
          'A similar post already exists. Its delivery needs to be checked before this request can continue.',
          0,
        );
      post = candidate;
    }
    if (
      typeof post.id !== 'string' ||
      !(
        row.payload.account.platform === 'whatsapp'
          ? /^[a-zA-Z0-9_.=:+-]{1,500}$/
          : /^[a-zA-Z0-9_-]{1,150}$/
      ).test(post.id)
    )
      throw new PostproxyError(
        'The service has not confirmed the post ID. Irsal will check the same request.',
        0,
      );
    await saveProviderState(row, post, lease);
  } catch (error) {
    if (
      row.status === 'cancelling' &&
      error instanceof PostproxyError &&
      error.providerStatus === 404
    ) {
      // A disappeared provider record is not proof that the network never received it.
      await db
        .prepare(
          "UPDATE social_deliveries SET status='unconfirmed',error='The service record is unavailable. Check the social account before sending again.',next_attempt_at=now()+interval '1 day',updated_at=now() WHERE id=? AND lease_token=?",
        )
        .bind(id, lease)
        .run();
    } else {
      const closedMessageWindow =
        row.payload.account.platform === 'whatsapp' &&
        error instanceof ApiError &&
        !(error instanceof PostproxyError) &&
        [400, 403, 404, 409].includes(error.status);
      const retryable =
        !closedMessageWindow &&
        (!(error instanceof PostproxyError) ||
          error.retryable ||
          (row.payload.account.platform === 'whatsapp' &&
            [408, 409].includes(error.providerStatus)));
      const next: DeliveryStatus = row.provider_post_id
        ? row.status
        : retryable
          ? 'unconfirmed'
          : 'failed';
      const delay = Math.max(
        error instanceof ZernioError ? (error.retryAfter ?? 0) : 0,
        Math.min(900, 30 * 2 ** Math.min(row.attempts, 5)),
      );
      await db
        .prepare(
          `UPDATE social_deliveries SET status=?,error=?,next_attempt_at=now()+(? * interval '1 second'),updated_at=now() WHERE id=? AND lease_token=?`,
        )
        .bind(
          next,
          row.provider_post_id &&
            error instanceof PostproxyError &&
            error.providerStatus === 404
            ? 'The service record is unavailable. Check the post on its platform; if you removed it, mark it as deleted in Irsal.'
            : safeProviderMessage(
                error instanceof Error
                  ? error.message
                  : 'The service is temporarily unavailable.',
              ),
          delay,
          id,
          lease,
        )
        .run();
    }
  } finally {
    await db
      .prepare(
        'UPDATE social_deliveries SET lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?',
      )
      .bind(id, lease)
      .run();
    // Keep delivery receipts moving when the browser closes or a webhook is
    // delayed. The persisted lease and backoff still arbitrate every lookup.
    // Long schedules and ambiguous expired submissions stay with the outbox.
    const followup = await db
      .prepare(`SELECT next_attempt_at FROM social_deliveries
        WHERE id=? AND owner_id=?
        AND status IN ('queued','submitting','unconfirmed','scheduled','publishing','retrying','cancelling','deleting')
        AND next_attempt_at<=now()+interval '15 minutes'`)
      .bind(id, row.owner_id)
      .first<{ next_attempt_at: string }>();
    if (followup)
      await runtimeEnv()
        .PUBLISH_QUEUE?.send(
          { id, kind: 'sync' },
          {
            delaySeconds: Math.max(
              1,
              Math.ceil(
                (Date.parse(followup.next_attempt_at) - Date.now()) / 1000,
              ),
            ),
          },
        )
        .catch(() => {});
  }
}

export async function actOnSocialDelivery(
  id: string,
  action: SocialDeliveryAction,
  requestId: string,
) {
  const row = await ownedRow(id),
    db = database();
  if (action === 'dismiss') {
    await db
      .prepare(`UPDATE social_deliveries SET attention_dismissed_at=now(),updated_at=now()
      WHERE id=? AND owner_id=? AND attention_dismissed_at IS NULL`)
      .bind(id, requestUser().id)
      .run();
    return delivery(await ownedRow(id));
  }
  if (action === 'refresh') {
    // Explicit checks can refresh an already-published post before its periodic sync.
    await db
      .prepare(`UPDATE social_deliveries SET next_attempt_at=now()
      WHERE id=? AND owner_id=? AND status IN ('published','deleting')
      AND (lease_until IS NULL OR lease_until<now())`)
      .bind(id, requestUser().id)
      .run();
    await runtimeEnv().PUBLISH_QUEUE?.send({ id, kind: 'sync' });
    return delivery(row);
  }
  if (action === 'hide') {
    if (!delivery(row).canHide)
      throw new ApiError('Only deleted posts can be removed from view.', 409);
    await db
      .prepare(`UPDATE social_deliveries SET hidden_at=COALESCE(hidden_at,now()),updated_at=now()
      WHERE id=? AND owner_id=? AND status='deleted'`)
      .bind(id, requestUser().id)
      .run();
    return delivery(await ownedRow(id));
  }
  if (action === 'mark-deleted') {
    if (row.status === 'deleted') return delivery(row);
    const changed = await db
      .prepare(`UPDATE social_deliveries SET status='deleted',deletion_source='user',permalink=NULL,error=NULL,updated_at=now()
      WHERE id=? AND owner_id=? AND status IN ('published','deleting')
      AND (lease_until IS NULL OR lease_until<now()) RETURNING id`)
      .bind(id, requestUser().id)
      .first();
    if (!changed)
      throw new ApiError(
        'This post is still being checked or is not published. Refresh and try again.',
        409,
      );
    return delivery(await ownedRow(id));
  }
  if (action === 'delete') {
    if (
      row.status === 'deleted' ||
      row.status === 'deleting' ||
      row.delete_request_id === requestId
    )
      return delivery(row);
    if (!delivery(row).canDelete)
      throw new ApiError(
        'This post cannot be deleted through this connection. Delete it on its platform first.',
        409,
      );
    const changed = await db
      .prepare(`UPDATE social_deliveries SET status='deleting',delete_request_id=?,delete_requested_at=now(),
      delete_submitted_at=NULL,error=NULL,next_attempt_at=now(),updated_at=now()
      WHERE id=? AND owner_id=? AND status='published' AND hidden_at IS NULL
      AND (lease_until IS NULL OR lease_until<now()) RETURNING id`)
      .bind(requestId, id, requestUser().id)
      .first();
    if (!changed)
      throw new ApiError(
        'This post changed while you were deleting it. Refresh and try again.',
        409,
      );
  } else if (action === 'cancel') {
    if (row.status === 'cancelled' || row.status === 'cancelling')
      return delivery(row);
    if (!delivery(row).canCancel)
      throw new ApiError(
        'Publishing has already started. This post can no longer be cancelled safely.',
        409,
      );
    const changed = await db
      .prepare(`UPDATE social_deliveries SET status=CASE WHEN first_attempt_at IS NULL THEN 'cancelled' ELSE 'cancelling' END,
      cancel_requested_at=now(),updated_at=now(),next_attempt_at=now()
      WHERE id=? AND owner_id=? AND (lease_until IS NULL OR lease_until<now()) AND
      ((status IN ('queued','scheduled') AND first_attempt_at IS NULL) OR (status='scheduled' AND scheduled_at>now()+interval '90 seconds')) RETURNING id`)
      .bind(id, requestUser().id)
      .first();
    if (!changed)
      throw new ApiError(
        'This post changed while you were cancelling it. Refresh its status.',
        409,
      );
  } else {
    if (row.retry_request_id === requestId) return delivery(row);
    if (!delivery(row).canRetry)
      throw new ApiError(
        'Only confirmed failed deliveries can be retried.',
        409,
      );
    if (row.provider_post_id) {
      const post = await providerRead(row);
      if (
        providerDeliveryState(post, row.payload.account, iso(row.scheduled_at))
          .status !== 'failed'
      )
        throw new ApiError(
          'This post is no longer marked failed. Refresh its delivery status.',
          409,
        );
    }
    if (
      row.payload.account.provider === 'zernio' &&
      row.payload.account.platform !== 'whatsapp' &&
      row.provider_post_id
    ) {
      const changed = await db
        .prepare(`UPDATE social_deliveries SET
        attempt_history=attempt_history || jsonb_build_array(jsonb_build_object('postId',provider_post_id,'request',provider_request,'error',error,'at',now())),
        status='retrying',retry_request_id=?,retry_submitted_at=NULL,error=NULL,next_attempt_at=now(),updated_at=now()
        WHERE id=? AND owner_id=? AND status='failed' AND (lease_until IS NULL OR lease_until<now()) RETURNING id`)
        .bind(requestId, id, requestUser().id)
        .first();
      if (!changed)
        throw new ApiError(
          'This delivery changed in another tab. Refresh its status.',
          409,
        );
      await runtimeEnv()
        .PUBLISH_QUEUE?.send({ id, kind: 'publish' })
        .catch(() => {});
      return delivery(await ownedRow(id));
    }
    const changed = await db
      .prepare(`UPDATE social_deliveries SET attempt_history=attempt_history || jsonb_build_array(jsonb_build_object('postId',provider_post_id,'request',provider_request,'error',error,'at',now())),
      status='queued',provider_post_id=NULL,provider_request=NULL,idempotency_key=?,first_attempt_at=NULL,
      retry_request_id=?,scheduled_at=CASE WHEN scheduled_at>now()+interval '1 minute' THEN scheduled_at ELSE NULL END,
      attempts=0,error=NULL,next_attempt_at=now(),updated_at=now() WHERE id=? AND owner_id=? AND status='failed' AND (lease_until IS NULL OR lease_until<now()) RETURNING id`)
      .bind(`irsal-retry-${id}-${requestId}`, requestId, id, requestUser().id)
      .first();
    if (!changed)
      throw new ApiError(
        'This delivery changed in another tab. Refresh its status.',
        409,
      );
  }
  await runtimeEnv()
    .PUBLISH_QUEUE?.send({ id, kind: 'sync' })
    .catch(() => {});
  return delivery(await ownedRow(id));
}

export async function readSocialDelivery(id: string) {
  return delivery(await ownedRow(id));
}

export async function listSocialDeliveries(
  options: {
    filter?: 'all' | 'attention' | 'scheduled' | 'published' | 'deleted';
    designId?: string;
    cursor?: string;
    limit?: number;
    trackedIds?: string[];
    fromDate?: string;
    toDate?: string;
  } = {},
) {
  const owner = requestUser().id,
    limit = Math.min(100, Math.max(1, options.limit ?? 40));
  const values: unknown[] = [owner];
  let where = ' WHERE d.owner_id=? AND d.hidden_at IS NULL';
  if (options.filter === 'attention')
    where +=
      " AND d.attention_dismissed_at IS NULL AND (d.status IN ('failed','unconfirmed') OR NULLIF(d.error,'') IS NOT NULL)";
  if (options.filter === 'scheduled')
    where +=
      " AND d.status IN ('queued','submitting','scheduled','publishing','retrying','cancelling')";
  if (options.filter === 'published') where += " AND d.status='published'";
  if (options.filter === 'deleted')
    where += " AND d.status IN ('deleting','deleted')";
  const upcoming = options.filter === 'scheduled';
  const orderColumn = upcoming
    ? 'COALESCE(d.scheduled_at,d.created_at)'
    : 'd.created_at';
  if (options.fromDate || options.toDate) {
    const from = Date.parse(options.fromDate ?? ''),
      to = Date.parse(options.toDate ?? '');
    if (
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      to <= from ||
      to - from > 62 * 86400000
    )
      throw new ApiError('Choose a calendar range of up to two months.');
    where +=
      ' AND COALESCE(d.scheduled_at,d.published_at,d.created_at)>=?::timestamptz AND COALESCE(d.scheduled_at,d.published_at,d.created_at)<?::timestamptz';
    values.push(options.fromDate, options.toDate);
  }
  if (options.designId) {
    where += ' AND b.design_id=?';
    values.push(options.designId);
  }
  if (options.cursor) {
    const [date, id] = options.cursor.split('|');
    if (
      !date ||
      !id ||
      !Number.isFinite(Date.parse(date)) ||
      !/^[a-f0-9-]{36}$/.test(id)
    )
      throw new ApiError('Invalid page cursor.');
    where += ` AND (${orderColumn},d.id)${upcoming ? '>' : '<'}(?::timestamptz,?)`;
    values.push(date, id);
  }
  const rows = (
    await database()
      .prepare(
        selection +
          where +
          ` ORDER BY ${orderColumn} ${upcoming ? 'ASC' : 'DESC'},d.id ${upcoming ? 'ASC' : 'DESC'} LIMIT ?`,
      )
      .bind(...values, limit + 1)
      .all<DeliveryRow>()
  ).results;
  const page = rows.slice(0, limit),
    last = page.at(-1);
  await dispatchSocialJobs(owner);
  // Include tombstones/status updates for older pages already open in another tab.
  const updates = options.trackedIds?.length
    ? (
        await database()
          .prepare(selection + ' WHERE d.owner_id=? AND d.id=ANY(?::text[])')
          .bind(owner, options.trackedIds.slice(0, 200))
          .all<DeliveryRow>()
      ).results.map(delivery)
    : [];
  return {
    deliveries: page.map(delivery),
    updates,
    nextCursor:
      rows.length > limit && last
        ? `${iso(upcoming ? (last.scheduled_at ?? last.created_at) : last.created_at)}|${last.id}`
        : null,
  };
}

export async function socialAnalytics(
  from: string,
  to: string,
  platform?: string,
  cursor?: string,
  format?: string,
  scope: { eventId?: string; accountId?: string; search?: string } = {},
) {
  const owner = requestUser().id;
  const values: unknown[] = [owner, from, to, socialSandbox()];
  let where =
    ' WHERE d.owner_id=? AND d.hidden_at IS NULL AND COALESCE(d.published_at,d.scheduled_at,d.created_at)>=?::timestamptz AND COALESCE(d.published_at,d.scheduled_at,d.created_at)<?::timestamptz AND b.sandbox=?';
  if (platform) {
    where += " AND d.payload->'account'->>'platform'=?";
    values.push(platform);
  }
  if (format) {
    where += " AND d.payload->>'format'=?";
    values.push(format);
  }
  if (scope.eventId) {
    where += ' AND b.design_id=?';
    values.push(scope.eventId);
  }
  // Account choices describe the event/date scope, independent of its active
  // account, search and page filters.
  const accountQuery = scope.eventId
    ? {
        sql:
          `SELECT DISTINCT ON (d.payload->>'accountId') d.payload->'account' AS account FROM social_deliveries d JOIN social_batches b ON b.id=d.batch_id AND b.owner_id=d.owner_id` +
          where +
          " ORDER BY d.payload->>'accountId',d.created_at DESC,d.id DESC",
        values: [...values],
      }
    : null;
  if (scope.accountId) {
    where += " AND d.payload->>'accountId'=?";
    values.push(scope.accountId);
  }
  if (scope.search?.trim()) {
    where +=
      " AND position(lower(?) in lower(concat_ws(' ',d.payload->>'caption',d.payload->'account'->>'name',b.design_name)))>0";
    values.push(scope.search.trim());
  }
  if (cursor) {
    const [date, id] = cursor.split('|');
    if (
      !date ||
      !id ||
      !Number.isFinite(Date.parse(date)) ||
      !/^[a-f0-9-]{36}$/.test(id)
    )
      throw new ApiError('Invalid page cursor.');
    where += ' AND (d.created_at,d.id)<(?::timestamptz,?)';
    values.push(date, id);
  }
  const [deliveryRows, accountRows] = await Promise.all([
    database()
      .prepare(
        selection + where + ' ORDER BY d.created_at DESC,d.id DESC LIMIT 201',
      )
      .bind(...values)
      .all<DeliveryRow>(),
    accountQuery
      ? database()
          .prepare(accountQuery.sql)
          .bind(...accountQuery.values)
          .all<{ account: SocialAccount }>()
      : Promise.resolve(null),
  ]);
  const rows = deliveryRows.results;
  const accounts = accountRows?.results.map((row) => row.account);
  const page = rows.slice(0, 200),
    ids = page.map((r) => r.id);
  const records = ids.length
    ? (
        await database()
          .prepare(`SELECT delivery_id,recorded_at,metrics,raw_stats FROM
    (SELECT *,row_number() OVER(PARTITION BY delivery_id ORDER BY recorded_at DESC) AS n FROM social_stats WHERE owner_id=? AND delivery_id=ANY(?::text[])) ranked
    WHERE n<=365 ORDER BY recorded_at`)
          .bind(owner, ids)
          .all<{
            delivery_id: string;
            recorded_at: string;
            metrics: Record<string, number>;
            raw_stats: Record<string, number>;
          }>()
      ).results
    : [];
  const linked = page.filter((r) => r.payload.trackedLink).map((r) => r.id);
  const guests = new Map(
    linked.length
      ? (
          await database()
            .prepare(postGuestCounts + ' AND l.delivery_id=ANY(?::text[]) GROUP BY l.delivery_id')
            .bind(owner, linked)
            .all<{ delivery_id: string; going: number; checked_in: number }>()
        ).results.map((r) => [
          r.delivery_id,
          { going: r.going, checkedIn: r.checked_in },
        ])
      : [],
  );
  const grouped = new Map<string, MetricRecord[]>();
  for (const r of records) {
    const list = grouped.get(r.delivery_id) ?? [];
    list.push({
      recordedAt: iso(r.recorded_at)!,
      metrics: r.metrics,
      raw: r.raw_stats,
    });
    grouped.set(r.delivery_id, list);
  }
  const posts: SocialAnalyticsPost[] = page.map((row) => ({
    ...delivery(row),
    records: grouped.get(row.id) ?? [],
    statsUnavailable: metricAvailability(
      row.payload.account.platform,
      row.payload.format,
      row.payload.account,
    ),
    guests: row.payload.trackedLink
      ? (guests.get(row.id) ?? { going: 0, checkedIn: 0 })
      : null,
  }));
  const pending = page.filter(
    (r) =>
      [
        'queued',
        'submitting',
        'unconfirmed',
        'publishing',
        'retrying',
        'cancelling',
        'deleting',
        'scheduled',
      ].includes(r.status) &&
      (!r.scheduled_at || Date.parse(r.scheduled_at) <= Date.now() + 60_000) &&
      Date.parse(r.next_attempt_at) <= Date.now() + 15 * 60_000,
  );
  const refresh = page
    .filter(
      (r) =>
        r.status === 'published' && Date.parse(r.next_attempt_at) <= Date.now(),
    )
    .slice(0, 20);
  await mapSocial(
    [
      ...refresh,
      ...pending.filter((r) => Date.parse(r.next_attempt_at) <= Date.now()),
    ].slice(0, 40),
    async (row) => {
      await runtimeEnv()
        .PUBLISH_QUEUE?.send({ id: row.id, kind: 'sync' })
        .catch(() => {});
    },
  );
  const last = page.at(-1);
  return {
    posts,
    ...(accounts ? { accounts } : {}),
    nextCursor:
      rows.length > 200 && last ? `${iso(last.created_at)}|${last.id}` : null,
    refreshing: refresh.length > 0 || pending.length > 0,
    sandbox: socialSandbox(),
  };
}

export async function listSocialComments(
  id: string,
  page = 1,
  cursor?: string,
): Promise<SocialCommentsResponse> {
  const row = await ownedRow(id);
  if (row.hidden_at || row.status !== 'published' || !row.provider_post_id)
    throw new ApiError('Comments are available for published posts.', 409);
  const unavailable = commentsUnavailable(
    row.payload.account.platform,
    row.payload.format,
    row.payload.account.provider,
  );
  if (unavailable) return { comments: [], nextPage: null, unavailable };
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
    throw new ApiError('Invalid comments page.');
  // The authenticated row supplies all provider identifiers. Never accept a
  // profile, group, or external post ID from the browser.
  const post = await providerRead(row);
  if (
    providerDeliveryState(post, row.payload.account, iso(row.scheduled_at))
      .status !== 'published'
  ) {
    await actOnSocialDelivery(id, 'refresh', crypto.randomUUID());
    throw new ApiError(
      'This post is no longer published. Irsal is updating its status.',
      409,
    );
  }
  if (row.payload.account.provider === 'zernio') {
    if (page > 1 && !cursor)
      throw new ApiError('Refresh comments before loading the next page.');
    const query = new URLSearchParams({
      accountId: row.payload.account.profileId,
      limit: '20',
    });
    if (cursor) query.set('cursor', cursor);
    const result = await zernio(
      `inbox/comments/${encodeURIComponent(row.provider_post_id)}?${query}`,
    );
    if (!Array.isArray(result.comments))
      throw new ZernioError('Comments could not be read. Try again.', 0);
    const convert = async (
      items: unknown,
      nested = false,
    ): Promise<Record<string, unknown>[]> =>
      Promise.all(
        objects(items).map(async (c) => ({
          id: c.id,
          status: 'synced',
          body: c.message,
          posted_at: c.createdTime,
          author_username: object(c.from).name || object(c.from).username,
          like_count: c.likeCount,
          is_hidden: c.isHidden,
          actions: {
            token: await signCommentGrant({
              owner: requestUser().id,
              delivery: row.id,
              post: row.provider_post_id!,
              account: row.payload.account.profileId,
              id: String(c.id),
              expires: Date.now() + 15 * 60_000,
              reply: c.canReply === true,
              remove: c.canDelete === true,
              hide: c.canHide === true,
              like: c.canLike === true,
              ...(typeof c.cid === 'string' ? { cid: c.cid } : {}),
              ...(typeof c.rootUri === 'string' ? { rootUri: c.rootUri } : {}),
              ...(typeof c.rootCid === 'string' ? { rootCid: c.rootCid } : {}),
              ...(typeof c.likeUri === 'string' ? { likeUri: c.likeUri } : {}),
            }),
            reply: c.canReply === true,
            remove: c.canDelete === true,
            hide: c.canHide === true,
            like: c.canLike === true,
            liked: c.isLiked === true,
          },
          replies: nested ? [] : await convert(c.replies, true),
        })),
      );

    const pagination = object(result.pagination);
    const next =
      pagination.hasMore === true && typeof pagination.cursor === 'string'
        ? pagination.cursor
        : null;
    if (pagination.hasMore === true && !next)
      throw new ZernioError(
        'The next comments page is unavailable. Try refreshing.',
        0,
      );
    return {
      comments: socialComments(await convert(result.comments)),
      nextPage: next ? page + 1 : null,
      nextCursor: next,
      unavailable: null,
    };
  }
  const query = new URLSearchParams({
    profile_group_id: row.payload.account.groupId,
    profile_id: row.payload.account.profileId,
    page: String(page),
    per_page: '20',
  });
  let response: Record<string, unknown>;
  try {
    response = await postproxy(
      `posts/${encodeURIComponent(row.provider_post_id)}/comments?${query}`,
    );
  } catch (error) {
    if (error instanceof PostproxyError && error.providerStatus === 405)
      return {
        comments: [],
        nextPage: null,
        unavailable:
          'Comments are not available for this post through this connection.',
      };
    throw error;
  }
  if (
    !Array.isArray(response.data) ||
    response.page !== page ||
    !Number.isSafeInteger(response.total) ||
    Number(response.total) < 0 ||
    !Number.isSafeInteger(response.per_page) ||
    Number(response.per_page) < 1
  )
    throw new PostproxyError(
      'Comments could not be read. Please try again.',
      0,
    );
  return {
    comments: socialComments(response.data),
    nextPage:
      page * Number(response.per_page) < Number(response.total)
        ? page + 1
        : null,
    unavailable: null,
  };
}

const commentActionSchema = z
  .object({
    requestId: z.uuid(),
    token: z.string().max(20000),
    action: z.enum(['reply', 'delete', 'hide', 'unhide', 'like', 'unlike']),
    message: z.string().trim().max(2000).optional(),
    confirmed: z.boolean().optional(),
  })
  .strict();
export async function actOnSocialComment(id: string, value: unknown) {
  const input = commentActionSchema.parse(value),
    row = await ownedRow(id),
    grant = await verifyCommentGrant(input.token);
  if (
    row.payload.account.provider !== 'zernio' ||
    row.status !== 'published' ||
    row.hidden_at ||
    grant.owner !== requestUser().id ||
    grant.delivery !== row.id ||
    grant.post !== row.provider_post_id ||
    grant.account !== row.payload.account.profileId
  )
    throw new ApiError('Comment not found.', 404);
  const required =
    input.action === 'reply'
      ? 'reply'
      : input.action === 'delete'
        ? 'remove'
        : ['hide', 'unhide'].includes(input.action)
          ? 'hide'
          : 'like';
  if (grant[required] !== true)
    throw new ApiError('This action is not available for this comment.', 409);
  if (input.action === 'reply' && !input.message)
    throw new ApiError('Write a reply first.');
  if (input.action === 'delete' && !input.confirmed)
    throw new ApiError('Confirm comment deletion.');
  const post = await providerRead(row);
  if (
    providerDeliveryState(post, row.payload.account, iso(row.scheduled_at))
      .status !== 'published'
  )
    throw new ApiError('This post is no longer published.', 409);
  let path = `inbox/comments/${encodeURIComponent(grant.post)}`,
    method = 'POST';
  let body: Record<string, unknown> = { accountId: grant.account };
  if (input.action === 'reply')
    body = {
      ...body,
      message: input.message,
      commentId: grant.id,
      parentCid: grant.cid,
      rootUri: grant.rootUri,
      rootCid: grant.rootCid,
    };
  else if (input.action === 'delete') {
    method = 'DELETE';
    path +=
      '?' +
      new URLSearchParams({ accountId: grant.account, commentId: grant.id });
  } else {
    path += `/${encodeURIComponent(grant.id)}/${['hide', 'unhide'].includes(input.action) ? 'hide' : 'like'}`;
    if (['unhide', 'unlike'].includes(input.action)) {
      method = 'DELETE';
      path +=
        '?' +
        new URLSearchParams({
          accountId: grant.account,
          ...(grant.likeUri ? { likeUri: grant.likeUri } : {}),
        });
    } else if (grant.cid) body.cid = grant.cid;
  }
  return executeSocialOperation({
    requestId: input.requestId,
    accountId: grant.account,
    resourceId: `comment:${grant.post}:${grant.id}`,
    kind: `comment.${input.action}`,
    path,
    method,
    body,
  });
}
