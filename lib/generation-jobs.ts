import { z } from 'zod';
import { canvasesFor, selectCanvas } from './canvases';
import type {
  Campaign,
  EventDetails,
  Format,
  PosterDocument,
} from './document';
import type { ImageComment } from './image-comments';
import {
  executePosterGeneration,
  posterGenerationRequestSchema,
  preparePosterGeneration,
  type PosterGenerationRequest,
} from './poster-generation';
import type { PostgresDatabase } from './postgres';
import { requestUser, runAsUser } from './request-user';
import { ApiError, database, runtimeEnv } from './server';
import { campaignSchema } from './validation';
import { requireActiveGroup } from './owned-assets';
import { campaignContextSchema } from './campaign-brand';
import { posterImageSource } from './image-design';
import { posterConversationFor } from './poster-conversation';

export type GenerationJobStatus = 'queued' | 'running' | 'succeeded' | 'failed';

export type GenerationResult = {
  event: EventDetails;
  document: PosterDocument;
  message: string;
  reflow: boolean;
  reviewed?: Format[];
  candidates?: PosterDocument[];
  selection?: string;
  selectionIssues?: string[];
  timings?: Record<string, number>;
  diagnostics?: Record<string, unknown>;
};

export type GenerationJobSummary = {
  id: string;
  designId: string;
  status: GenerationJobStatus;
  progress: string;
  createdAt: string;
};

export type GenerationJobDetail = GenerationJobSummary & {
  source: Campaign;
  operation: NonNullable<PosterGenerationRequest['job']>;
  brief: string;
  comments: ImageComment[];
  /** The exact owner-checked references accepted for this job. */
  assets?: string[];
  format: Format;
  customSize?: { width: number; height: number };
  result?: GenerationResult;
  failure?: {
    error: string;
    status: number;
    failedStage?: string;
    timings?: Record<string, number>;
    diagnostic?: Record<string, unknown>;
  };
  totalMs?: number;
};

type GenerationJobRow = {
  id: string;
  design_id: string;
  status: GenerationJobStatus;
  progress: string;
  request_payload?: string;
  source_payload?: string;
  result_payload?: string | null;
  http_status?: number | null;
  failed_stage?: string | null;
  enqueued_at?: string | null;
  created_at: string;
  finished_at?: string | null;
};

type GenerationQueueMessage = { id: string };

const interruptedResult = JSON.stringify({
  error:
    'Generation was interrupted before its result was confirmed. Send again to retry.',
  failedStage: 'interrupted',
});

function generationQueue() {
  return runtimeEnv().GENERATION_QUEUE;
}

export function queueGenerationAvailable() {
  return typeof generationQueue()?.send === 'function';
}

function summary(row: GenerationJobRow): GenerationJobSummary {
  return {
    id: row.id,
    designId: row.design_id,
    status: row.status,
    progress: row.progress,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function parseObject(value: string | null | undefined) {
  if (!value) return {};
  return JSON.parse(value) as Record<string, unknown>;
}

function boundedTimings(value: unknown) {
  if (!value || typeof value !== 'object') return undefined;
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, timing]) =>
        /^[a-z_]+$/.test(key) &&
        typeof timing === 'number' &&
        Number.isFinite(timing) &&
        timing >= 0,
    ),
  );
}

function diagnostic(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function detail(row: GenerationJobRow): GenerationJobDetail {
  const request = posterGenerationRequestSchema.parse(
    parseObject(row.request_payload),
  );
  if (!request.job)
    throw new Error('A generation job is missing its contract.');
  const source = campaignSchema.parse(parseObject(row.source_payload));
  const body = parseObject(row.result_payload);
  const started = Date.parse(row.created_at);
  const finished = row.finished_at ? Date.parse(row.finished_at) : NaN;
  return {
    ...summary(row),
    source,
    operation: request.job,
    brief: request.brief,
    assets: request.assets,
    comments: request.comments.map((comment) =>
      // Uploaded crop URLs are execution details, not saved comments.
      (({ cropUrl: _cropUrl, ...saved }) => saved)(comment),
    ),
    format: request.format,
    customSize: request.customSize,
    ...(row.status === 'succeeded'
      ? { result: body as unknown as GenerationResult }
      : row.status === 'failed'
        ? {
            failure: {
              error:
                typeof body.error === 'string'
                  ? body.error.slice(0, 1000)
                  : 'Irsal couldn’t finish that request. Please try again.',
              status: row.http_status ?? 500,
              failedStage: row.failed_stage?.slice(0, 80),
              timings: boundedTimings(body.timings),
              diagnostic: diagnostic(body.diagnostic),
            },
          }
        : {}),
    ...(Number.isFinite(started) && Number.isFinite(finished)
      ? { totalMs: Math.max(0, Math.round(finished - started)) }
      : {}),
  };
}

async function sourceForJob(
  db: PostgresDatabase,
  designId: string,
  revision: number,
) {
  const row = await db
    .prepare(`SELECT r.payload::text AS payload
    FROM revisions r JOIN campaigns c ON c.id=r.campaign_id
    WHERE r.campaign_id=? AND r.revision=? AND c.owner_id=?`)
    .bind(designId, revision, requestUser().id)
    .first<{ payload: string }>();
  if (!row) throw new ApiError('Reopen this design before generating.', 409);
  return campaignSchema.parse(parseObject(row.payload));
}

/** Replace client-supplied campaign state with the exact saved revision. */
async function durableRequest(
  db: PostgresDatabase,
  input: PosterGenerationRequest,
) {
  if (!input.job)
    throw new ApiError('Reload the studio before generating a poster.', 409);
  const source = await sourceForJob(
    db,
    input.job.designId,
    input.job.sourceRevision,
  );
  if (
    source.id !== input.job.designId ||
    source.revision !== input.job.sourceRevision
  )
    throw new ApiError('Reopen this design before generating.', 409);
  await requireActiveGroup(source.campaignId);
  const userMessage = input.job.userMessageId
    ? source.messages?.find(
        (message) => message.id === input.job!.userMessageId,
      )
    : undefined;
  if (input.job.userMessageId && userMessage?.role !== 'user')
    throw new ApiError('The saved poster request is no longer available.', 409);
  // The client identifies a saved message, never authorizes attachment URLs.
  // Later uploads stay in the Event queue and cannot enter this request.
  const attachments = input.job.userMessageId
    ? userMessage!.attachments
    : source.attachments;
  const canvases = canvasesFor(source);
  const inputCanvas = canvases.find(
    (canvas) => canvas.id === input.job!.inputCanvasId,
  );
  const targetCanvas = canvases.find(
    (canvas) => canvas.id === input.job!.targetCanvasId,
  );
  if (!inputCanvas || !targetCanvas)
    throw new ApiError(
      'The poster changed before generation could start.',
      409,
    );
  if (input.job.targetCanvasId !== (source.activeCanvasId ?? 'main'))
    throw new ApiError('Reopen the selected poster before generating.', 409);
  if (input.job.kind === 'format') {
    if (
      input.job.resultCanvasId ||
      !inputCanvas.document.layers.length ||
      targetCanvas.sourceCanvasId !== inputCanvas.id ||
      targetCanvas.format !== input.format
    )
      throw new ApiError(
        'The requested format no longer matches its source.',
        409,
      );
  } else if (
    input.job.inputCanvasId !== input.job.targetCanvasId ||
    input.format !== inputCanvas.format ||
    !!input.job.resultCanvasId !== !!inputCanvas.document.layers.length
  )
    throw new ApiError(
      'The poster changed before generation could start.',
      409,
    );
  if (
    input.job.resultCanvasId &&
    canvases.some((canvas) => canvas.id === input.job!.resultCanvasId)
  )
    throw new ApiError('The generated poster ID is already in use.', 409);
  if (input.job.resultCanvasId && canvases.length >= 12)
    throw new ApiError(
      'This design has 12 posters. Remove one before generating another version.',
      409,
    );

  const selected = selectCanvas(source, inputCanvas.id);
  const outputCanvas = input.job.kind === 'format' ? targetCanvas : inputCanvas;
  const normalized = posterGenerationRequestSchema.parse({
    ...input,
    savedEvent: source.event,
    savedLifecycle: source.lifecycle,
    savedLocation: source.eventLocation ?? null,
    conversation:
      input.job.kind === 'format'
        ? undefined
        : posterConversationFor(source, input.job.userMessageId),
    campaignId: source.campaignId ?? null,
    format: outputCanvas.format,
    customSize: outputCanvas.document.customSize,
    current:
      inputCanvas.document.layers.length || input.newIdea
        ? { ...selected, activeCanvasId: inputCanvas.id }
        : undefined,
    assets: attachments?.map((asset) => asset.url) ?? [],
    brandSelection: source.brandSelection,
    ...(input.job.kind === 'format'
      ? {
          sourceUrl:
            posterImageSource(inputCanvas.document, inputCanvas.format) ??
            input.sourceUrl,
          newIdea: false,
          comments: [],
          annotatedUrl: undefined,
          assets: [],
        }
      : {}),
  });
  const prepared = await preparePosterGeneration(
    normalized,
    undefined,
    source.organizationOverrides,
  );
  // Freeze owner-checked campaign direction alongside the exact design revision.
  // Later folder moves/deletion or brand edits must not rewrite accepted work.
  return {
    source,
    request: {
      ...prepared.input,
      campaignId: null,
      campaignContext: prepared.campaignContext ?? null,
    },
  };
}

async function publishJob(id: string, db = database()) {
  const queue = generationQueue();
  if (!queue) throw new Error('Generation queue is not configured.');
  await queue.send({ id } satisfies GenerationQueueMessage, {
    contentType: 'json',
  });
  await db
    .prepare(
      "UPDATE generation_jobs SET enqueued_at=now(),progress='Waiting to start…' WHERE id=? AND status='queued'",
    )
    .bind(id)
    .run();
}

function interruptedGenerationUpdate(
  db: PostgresDatabase,
  id?: string,
  ownerId?: string,
) {
  return db
    .prepare(`UPDATE generation_jobs SET status='failed',http_status=500,
    result_payload=?::jsonb,failed_stage='interrupted',finished_at=now(),
    lease_token=NULL,lease_until=NULL,progress='Generation was interrupted.'
    WHERE status='running' AND (lease_until IS NULL OR lease_until<now())${id ? ' AND id=?' : ''}${ownerId ? ' AND owner_id=?' : ''}`)
    .bind(
      interruptedResult,
      ...(id ? [id] : []),
      ...(ownerId ? [ownerId] : []),
    );
}

async function failInterruptedGenerations(db: PostgresDatabase, id?: string) {
  await interruptedGenerationUpdate(db, id).run();
}

async function replayGeneration(
  db: PostgresDatabase,
  row: GenerationJobRow,
  input: PosterGenerationRequest,
) {
  const accepted = posterGenerationRequestSchema.parse(
    parseObject(row.request_payload),
  ).job;
  const key = (job: PosterGenerationRequest['job']) =>
    JSON.stringify([
      job?.requestId,
      job?.designId,
      job?.sourceRevision,
      job?.kind,
      job?.inputCanvasId,
      job?.targetCanvasId,
      job?.resultCanvasId,
      job?.userMessageId,
    ]);
  if (row.design_id !== input.job!.designId || key(accepted) !== key(input.job))
    throw new ApiError('This generation request is already in use.', 409);
  if (row.status === 'queued' && !row.enqueued_at)
    try {
      await publishJob(row.id, db);
    } catch {
      console.error('Generation queue dispatch will retry.');
    }
  return summary(row);
}

export async function enqueueGeneration(
  input: PosterGenerationRequest,
  origin: string,
) {
  const db = database();
  if (!input.job)
    throw new ApiError('Reload the studio before generating a poster.', 409);
  const existing = await db
    .prepare(`SELECT id,design_id,status,progress,enqueued_at,created_at,request_payload::text
    FROM generation_jobs WHERE owner_id=? AND request_id=?`)
    .bind(requestUser().id, input.job.requestId)
    .first<GenerationJobRow>();
  if (existing) return replayGeneration(db, existing, input);
  const { source, request } = await durableRequest(db, input);
  const id = crypto.randomUUID();
  const activeEvent = `FROM campaigns c JOIN campaign_groups g
    ON g.id=c.group_id AND g.owner_id=c.owner_id
    WHERE c.id=? AND c.owner_id=? AND c.group_id=? AND g.archived=0
    AND COALESCE((c.payload->>'archived')::boolean,false)=false`;
  // Serialize new acceptance with event edits/deletion and organization archive.
  // Existing receipts above remain replayable even after eligibility changes.
  const [, inserted] = await db.batch([
    db
      .prepare(`SELECT c.id ${activeEvent} FOR UPDATE OF c FOR SHARE OF g`)
      .bind(source.id, requestUser().id, source.campaignId),
    db
      .prepare(`INSERT INTO generation_jobs(
      id,request_id,owner_id,design_id,origin,request_payload,source_payload)
      SELECT ?,?,?,?,?,?,? ${activeEvent}
      ON CONFLICT(owner_id,request_id) DO NOTHING
      RETURNING id,design_id,status,progress,created_at`)
      .bind(
        id,
        input.job.requestId,
        requestUser().id,
        source.id,
        origin,
        JSON.stringify(request),
        JSON.stringify(source),
        source.id,
        requestUser().id,
        source.campaignId,
      ),
  ]);
  const created = z
    .object({
      id: z.uuid(),
      design_id: z.uuid(),
      status: z.literal('queued'),
      progress: z.string(),
      created_at: z.coerce.date().transform((value) => value.toISOString()),
    })
    .optional()
    .parse(inserted.results[0]);
  if (!created) {
    const existing = await db
      .prepare(`SELECT id,design_id,status,progress,enqueued_at,created_at,request_payload::text
      FROM generation_jobs WHERE owner_id=? AND request_id=?`)
      .bind(requestUser().id, input.job.requestId)
      .first<GenerationJobRow>();
    if (!existing)
      throw new ApiError(
        'The event is no longer active in this organization. Reopen it before generating.',
        409,
      );
    return replayGeneration(db, existing, input);
  }
  try {
    await publishJob(created.id, db);
  } catch {
    // The PostgreSQL row is the outbox. Scheduled maintenance will publish it.
    console.error('Generation queue dispatch will retry.');
  }
  return summary(created);
}

async function markAppliedJobs(db: PostgresDatabase, ownerId: string) {
  await db
    .prepare(`UPDATE generation_jobs j SET consumed_at=now()
    WHERE j.owner_id=? AND j.status IN ('succeeded','failed')
    AND j.consumed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM campaigns c WHERE c.owner_id=j.owner_id AND (
        c.payload#>>'{generation,jobId}'=j.id OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(COALESCE(c.payload->'canvases','[]'::jsonb)) canvas
          WHERE canvas#>>'{generation,jobId}'=j.id
        )
      )
    )`)
    .bind(ownerId)
    .run();
}

export async function listGenerationJobs() {
  const db = database();
  // A reconnect is also an opportunity to flush a request whose first Queue
  // send failed after its durable database write.
  await dispatchQueuedGenerations(10);
  await markAppliedJobs(db, requestUser().id);
  const rows = await db
    .prepare(`SELECT id,design_id,status,progress,created_at
    FROM generation_jobs WHERE owner_id=? AND consumed_at IS NULL
    ORDER BY created_at LIMIT 10`)
    .bind(requestUser().id)
    .all<GenerationJobRow>();
  return rows.results.map(summary);
}

export function readGenerationJob(id: string): Promise<GenerationJobDetail>;
export function readGenerationJob(
  id: string,
  progressOnly: boolean,
): Promise<GenerationJobDetail | GenerationJobSummary>;
export async function readGenerationJob(id: string, progressOnly = false) {
  const db = database();
  const ownerId = requestUser().id;
  // Lease recovery and the read share one database round trip/transaction.
  // Only the first read and terminal response need the immutable source.
  const payload = (column: string) =>
    progressOnly
      ? `CASE WHEN status IN ('succeeded','failed') THEN ${column}::text END AS ${column}`
      : `${column}::text`;
  const [, rows] = await db.batch([
    interruptedGenerationUpdate(db, id, ownerId),
    db
      .prepare(`SELECT id,design_id,status,progress,${payload('request_payload')},
    ${payload('source_payload')},${payload('result_payload')},http_status,failed_stage,
    enqueued_at,created_at,finished_at
    FROM generation_jobs WHERE id=? AND owner_id=? AND consumed_at IS NULL`)
      .bind(id, ownerId),
  ]);
  const row = rows.results[0] as GenerationJobRow | undefined;
  if (!row) throw new ApiError('Generation job not found.', 404);
  if (
    row.status === 'queued' &&
    (!row.enqueued_at ||
      Date.parse(row.enqueued_at) < Date.now() - 5 * 60 * 1000)
  )
    try {
      await publishJob(row.id, db);
    } catch {
      console.error('Generation queue dispatch will retry.');
    }
  return progressOnly && (row.status === 'queued' || row.status === 'running')
    ? summary(row)
    : detail(row);
}

export async function claimGenerationJob(id: string) {
  const token = crypto.randomUUID();
  const row = await database()
    .prepare(`UPDATE generation_jobs SET lease_token=?,
    lease_until=now()+interval '5 minutes'
    WHERE id=? AND owner_id=? AND status IN ('succeeded','failed')
    AND consumed_at IS NULL AND (lease_until IS NULL OR lease_until<now())
    RETURNING id`)
    .bind(token, id, requestUser().id)
    .first<{ id: string }>();
  if (!row)
    throw new ApiError(
      'This poster is already being saved in another studio session.',
      409,
    );
  return { token };
}

export async function consumeGenerationJob(id: string, token: unknown) {
  const receipt = z.uuid().parse(token);
  const row = await database()
    .prepare(`UPDATE generation_jobs SET consumed_at=now()
    WHERE id=? AND owner_id=? AND status IN ('succeeded','failed')
    AND consumed_at IS NULL AND lease_token=? RETURNING id`)
    .bind(id, requestUser().id, receipt)
    .first<{ id: string }>();
  if (!row) throw new ApiError('Generation job is not ready.', 409);
  return { consumed: row.id };
}

type ClaimedJob = {
  id: string;
  origin: string;
  request_payload: string;
  owner_id: string;
  email: string;
  workos_id: string;
};

export type GenerationJobServices = {
  db: PostgresDatabase;
  execute: typeof executePosterGeneration;
};

/** Claim before the paid call. A stale redelivery fails closed rather than
 * submitting an ambiguous second image request. */
export async function processGenerationJob(
  id: string,
  services: GenerationJobServices = {
    db: database(),
    execute: executePosterGeneration,
  },
): Promise<'done' | 'retry'> {
  const { db, execute } = services;
  const token = crypto.randomUUID();
  const claimed = await db
    .prepare(`WITH eligible AS (
      SELECT j.id,u.email,u.workos_id FROM generation_jobs j
      JOIN studio_users u ON u.id=j.owner_id
      WHERE j.id=? AND j.status='queued' AND j.consumed_at IS NULL
      AND u.enabled=1 FOR UPDATE OF j SKIP LOCKED
    )
    UPDATE generation_jobs j SET status='running',attempts=attempts+1,
      lease_token=?,lease_until=now()+interval '8 minutes',
      started_at=COALESCE(started_at,now()),progress='Preparing your design…'
    FROM eligible e WHERE j.id=e.id
    RETURNING j.id,j.origin,j.request_payload::text,j.owner_id,e.email,e.workos_id`)
    .bind(id, token)
    .first<ClaimedJob>();
  if (!claimed) {
    const state = await db
      .prepare(`SELECT status,lease_until>now() AS active
      FROM generation_jobs WHERE id=?`)
      .bind(id)
      .first<{ status: GenerationJobStatus; active: boolean }>();
    if (state?.status === 'running' && state.active) return 'retry';
    if (state?.status === 'running') await failInterruptedGenerations(db, id);
    return 'done';
  }

  let progressWrites = Promise.resolve();
  const progress = (message: string) => {
    const bounded = message.slice(0, 240);
    // Progress is best effort. A transient write failure must not discard an
    // otherwise valid image result.
    progressWrites = progressWrites
      .catch(() => {})
      .then(async () => {
        await db
          .prepare(`UPDATE generation_jobs SET progress=?
          WHERE id=? AND status='running' AND lease_token=?`)
          .bind(bounded, id, token)
          .run();
      })
      .catch(() => {});
  };
  try {
    const response = await runAsUser(
      {
        id: claimed.owner_id,
        email: claimed.email,
        workosId: claimed.workos_id,
      },
      () => {
        const payload = parseObject(claimed.request_payload);
        // Only this internal queue transport can supply a frozen context. The
        // public request schema strips it and acceptance resolves it afresh.
        const context =
          payload.campaignContext == null
            ? null
            : campaignContextSchema.parse(payload.campaignContext);
        return execute(payload, claimed.origin, progress, context);
      },
    );
    const body = (await response.json()) as Record<string, unknown>;
    await progressWrites;
    const succeeded = response.status >= 200 && response.status < 300;
    await db
      .prepare(`UPDATE generation_jobs SET status=?,result_payload=?::jsonb,
      http_status=?,failed_stage=?,timings=?::jsonb,finished_at=now(),
      progress=?,lease_token=NULL,lease_until=NULL
      WHERE id=? AND status='running' AND lease_token=?`)
      .bind(
        succeeded ? 'succeeded' : 'failed',
        JSON.stringify(body),
        response.status,
        typeof body.failedStage === 'string'
          ? body.failedStage.slice(0, 80)
          : null,
        JSON.stringify(boundedTimings(body.timings) ?? {}),
        succeeded ? 'Your design is ready.' : 'Generation needs attention.',
        id,
        token,
      )
      .run();
  } catch {
    await progressWrites.catch(() => {});
    await db
      .prepare(`UPDATE generation_jobs SET status='failed',http_status=500,
      result_payload=?::jsonb,failed_stage='server',finished_at=now(),
      progress='Generation needs attention.',lease_token=NULL,lease_until=NULL
      WHERE id=? AND status='running' AND lease_token=?`)
      .bind(
        JSON.stringify({
          error: 'Irsal couldn’t finish that request. Please try again.',
          failedStage: 'server',
        }),
        id,
        token,
      )
      .run();
  }
  return 'done';
}

/** Retry unsent jobs and old Queue deliveries that may have exhausted retries. */
export async function dispatchQueuedGenerations(limit = 25) {
  if (!queueGenerationAvailable()) return 0;
  const db = database();
  await failInterruptedGenerations(db);
  const rows = await db
    .prepare(`SELECT id FROM generation_jobs
    WHERE status='queued' AND (
      enqueued_at IS NULL OR enqueued_at<now()-interval '15 minutes'
    )
    ORDER BY created_at LIMIT ?`)
    .bind(Math.max(1, Math.min(100, Math.floor(limit))))
    .all<{ id: string }>();
  let sent = 0;
  for (const row of rows.results) {
    try {
      await publishJob(row.id, db);
      sent++;
    } catch {
      console.error('Generation queue dispatch will retry.');
    }
  }
  return sent;
}

export function generationQueueMessage(value: unknown): GenerationQueueMessage {
  return z.object({ id: z.uuid() }).parse(value);
}
