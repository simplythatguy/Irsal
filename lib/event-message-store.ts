import { z } from 'zod';
import { database } from './server';
import { ApiError } from './http-security';
import { requestUser } from './request-user';
import { ownedEvent, guestWriteError } from './event-operations-store';
import { communicationStateSchema, emailScheduleShape, emailWhenLine } from './event-communications';
import {
  batchDecisionSchema,
  messageAudiences,
  messageReviewSchema,
  type MessageAudience,
  type MessageBatch,
  type MessageBatchKind,
  type MessageBatchSummary,
  type MessageExclusion,
  type MessageOverview,
} from './event-messages';
import {
  emailConfiguration,
  emailConfigurationDiagnostic,
  providerEmailSchema,
  type EmailConfiguration,
} from './email-provider';
import {
  emailDigest,
  emailKeyFingerprint,
  sealEventEmail,
} from './event-email-crypto';

type Statement = ReturnType<ReturnType<typeof database>['prepare']>;
export const MESSAGE_RECIPIENT_LIMIT = 1000;
export const messagePayloadContext = (
  ownerId: string,
  eventId: string,
  id: string,
) => ['event-message-payload:v1', ownerId, eventId, id].join(':');

const timestampSchema = z
  .union([z.date(), z.string()])
  .transform((v) => new Date(v).toISOString());
const pageSchema = z.object({
  slug: z.string(),
  revision: z.coerce.number().int(),
  state: z.string(),
  organization: z.string().nullable(),
  snapshot: z.object({
    title: z.string().default('Event'),
    organizer: z.string().default(''),
    date: z.string().default(''),
    time: z.string().default(''),
    venue: z.string().default(''),
    ...emailScheduleShape,
  }),
});
export type PublishedPage = z.infer<typeof pageSchema>;
const batchRowSchema = z.object({
  id: z.string(),
  kind: z.enum(['message', 'invitation']),
  revision: z.coerce.number().int(),
  state: z.enum(['review', 'confirmed', 'cancelled']),
  audience: z.enum(messageAudiences).nullable(),
  request_hash: z.string(),
  subject: z.string(),
  message: z.string(),
  preview: z.string(),
  excluded: z.array(z.unknown()),
  page_revision: z.coerce.number().int(),
  recipient_count: z.coerce.number().int(),
  key_fingerprint: z.string(),
  provider_domain_id: z.string(),
  send_at: timestampSchema,
  created_at: timestampSchema,
  expires_at: timestampSchema,
  confirmed_at: timestampSchema.nullable(),
  cancelled_at: timestampSchema.nullable(),
  total: z.coerce.number().int(),
  waiting: z.coerce.number().int(),
  sent: z.coerce.number().int(),
  delivered: z.coerce.number().int(),
  failed: z.coerce.number().int(),
  unknown: z.coerce.number().int(),
  cancelled: z.coerce.number().int(),
});
const recipientRowSchema = z.object({
  id: z.string(),
  recipient_type: z.enum(['guest', 'invitation']),
  recipient_id: z.string(),
  recipient_revision: z.coerce.number().int(),
  name: z.string(),
  email: z.string(),
  state: communicationStateSchema,
  attention: z.string(),
  accepted_at: timestampSchema.nullable(),
  delivered_at: timestampSchema.nullable(),
});
const exclusionSchema = z.object({
  type: z.enum(['guest', 'invitation', 'person']),
  id: z.string().nullable(),
  name: z.string(),
  email: z.string(),
  reason: z.enum([
    'no_email',
    'duplicate_email',
    'already_registered',
    'already_invited',
    'declined',
  ]),
});
const audienceRowSchema = z.object({
  recipient_type: z.enum(['guest', 'invitation']),
  recipient_id: z.string(),
  recipient_revision: z.coerce.number().int(),
  email: z.string(),
  name: z.string(),
  reason: z.enum(['no_email', 'duplicate_email']).nullable(),
});

const batchColumns = `b.*,count(m.id) AS total,
  count(m.id) FILTER (WHERE m.state IN ('review','queued','submitting')) AS waiting,
  count(m.id) FILTER (WHERE m.state IN ('accepted','delivered','bounced','complained')) AS sent,
  count(m.id) FILTER (WHERE m.state='delivered') AS delivered,
  count(m.id) FILTER (WHERE m.state IN ('failed','bounced','complained')) AS failed,
  count(m.id) FILTER (WHERE m.state='unknown') AS unknown,
  count(m.id) FILTER (WHERE m.state='cancelled') AS cancelled`;

export function requireEmailConfiguration() {
  const config = emailConfiguration();
  if (!config.enabled)
    throw new ApiError(
      'Attendee email is not configured. No email was queued.',
      503,
    );
  return config;
}
export function checkSendAt(sendAt: string | null) {
  if (
    sendAt &&
    (Date.parse(sendAt) <= Date.now() ||
      Date.parse(sendAt) > Date.now() + 366 * 86400000)
  )
    throw new ApiError('Choose a future send time within one year.', 400);
}
export const oneLine = (value: string, fallback: string, max = 150) =>
  value
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, max) || fallback;
export const publicEventUrl = (config: EmailConfiguration, slug: string) =>
  config.origin + '/e/' + encodeURIComponent(slug);

export async function publishedPage(eventId: string, ownerId: string) {
  const row = await database()
    .prepare(
      `SELECT r.slug,r.revision,r.state,r.snapshot,g.name AS organization FROM event_registrations r
       JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id
       LEFT JOIN campaign_groups g ON g.id=c.group_id AND g.owner_id=c.owner_id
       WHERE r.event_id=? AND r.owner_id=? AND r.state<>'draft' AND r.snapshot IS NOT NULL`,
    )
    .bind(eventId, ownerId)
    .first();
  if (!row)
    throw new ApiError('Publish the event page before emailing guests.', 409);
  return pageSchema.parse(row);
}

export type PreparedRecipient = {
  id: string;
  recipient_type: 'guest' | 'invitation';
  recipient_id: string;
  recipient_revision: number;
  name: string;
  email: string;
  sealed_payload: string;
  payload_hash: string;
};
/** Seal one provider payload per recipient, bound to that recipient row. */
export async function sealRecipient(
  config: EmailConfiguration,
  scope: { ownerId: string; eventId: string },
  recipient: Omit<PreparedRecipient, 'sealed_payload' | 'payload_hash'>,
  content: { subject: string; text: string },
): Promise<PreparedRecipient> {
  const payload = JSON.stringify(
    providerEmailSchema.parse({
      from: config.from,
      to: [recipient.email],
      ...content,
    }),
  );
  return {
    ...recipient,
    sealed_payload: await sealEventEmail(
      payload,
      config.encryptionKey,
      messagePayloadContext(scope.ownerId, scope.eventId, recipient.id),
    ),
    payload_hash: await emailDigest(payload),
  };
}

/**
 * Save the batch, any statements that must exist before its recipients, and
 * every recipient row in one transaction. The page revision guard makes the
 * insert fail if the published page changed after it was read.
 */
export async function saveBatch(
  config: EmailConfiguration,
  input: {
    id: string;
    ownerId: string;
    eventId: string;
    kind: MessageBatchKind;
    audience: MessageAudience | null;
    requestId: string;
    requestHash: string;
    pageRevision: number;
    subject: string;
    message: string;
    preview: string;
    excluded: MessageExclusion[];
    sendAt: string | null;
    recipients: PreparedRecipient[];
    before?: Statement[];
  },
) {
  const fingerprint = await emailKeyFingerprint(config.encryptionKey);
  const db = database();
  const batch = db
    .prepare(
      `INSERT INTO event_message_batches(id,owner_id,event_id,kind,audience,request_id,request_hash,page_revision,subject,message,preview,excluded,recipient_count,key_fingerprint,provider_domain_id,send_at,expires_at)
       SELECT ?,r.owner_id,r.event_id,?,?,?,?,r.revision,?,?,?,?::jsonb,?,?,?,COALESCE(?::timestamptz,now()),now()+interval '30 minutes'
       FROM event_registrations r WHERE r.event_id=? AND r.owner_id=? AND r.revision=? AND r.state<>'draft'
       ON CONFLICT(owner_id,event_id,request_id) DO NOTHING`,
    )
    .bind(
      input.id,
      input.kind,
      input.audience,
      input.requestId,
      input.requestHash,
      input.subject,
      input.message,
      input.preview,
      JSON.stringify(input.excluded),
      input.recipients.length,
      fingerprint,
      config.domainId,
      input.sendAt,
      input.eventId,
      input.ownerId,
      input.pageRevision,
    );
  const recipients = db
    .prepare(
      `INSERT INTO event_message_recipients(id,batch_id,owner_id,event_id,recipient_type,recipient_id,recipient_revision,name,email,sealed_payload,payload_hash,key_fingerprint,provider_domain_id,send_at,expires_at)
       SELECT x.id,b.id,b.owner_id,b.event_id,x.recipient_type,x.recipient_id,x.recipient_revision,x.name,x.email,x.sealed_payload,x.payload_hash,b.key_fingerprint,b.provider_domain_id,b.send_at,b.expires_at
       FROM event_message_batches b CROSS JOIN jsonb_to_recordset(?::jsonb) AS x(id text,recipient_type text,recipient_id text,recipient_revision integer,name text,email text,sealed_payload text,payload_hash text)
       WHERE b.id=? AND b.owner_id=? AND b.event_id=?`,
    )
    .bind(
      JSON.stringify(input.recipients),
      input.id,
      input.ownerId,
      input.eventId,
    );
  try {
    await db.batch([batch, ...(input.before ?? []), recipients]);
  } catch (error) {
    const code = (error as { code?: string }).code;
    // A concurrent identical request or a page change leaves no batch to attach to.
    if (code !== '23503' && code !== '23514') return guestWriteError(error);
  }
  const saved = await batchByRequest(
    input.eventId,
    input.ownerId,
    input.requestId,
  );
  if (!saved || saved.request_hash !== input.requestHash)
    throw new ApiError(
      'The event page or guest list changed. Review it again.',
      409,
    );
  return readBatch(input.eventId, input.ownerId, saved.id, input.kind);
}

async function batchRows(
  where: string,
  values: unknown[],
  limit = 50,
): Promise<z.infer<typeof batchRowSchema>[]> {
  const rows = await database()
    .prepare(
      `SELECT ${batchColumns} FROM event_message_batches b
       LEFT JOIN event_message_recipients m ON m.batch_id=b.id
       WHERE ${where} GROUP BY b.id ORDER BY b.created_at DESC,b.id DESC LIMIT ?`,
    )
    .bind(...values, limit)
    .all();
  return rows.results.map((row) => batchRowSchema.parse(row));
}
export async function batchByRequest(
  eventId: string,
  ownerId: string,
  requestId: string,
) {
  return (
    await batchRows('b.owner_id=? AND b.event_id=? AND b.request_id=?', [
      ownerId,
      eventId,
      requestId,
    ])
  )[0];
}
function summary(row: z.infer<typeof batchRowSchema>): MessageBatchSummary {
  return {
    id: row.id,
    kind: row.kind,
    revision: row.revision,
    state: row.state,
    audience: row.audience,
    subject: row.subject,
    message: row.message,
    pageRevision: row.page_revision,
    recipientCount: row.recipient_count,
    counts: {
      recipients: row.total,
      waiting: row.waiting,
      sent: row.sent,
      delivered: row.delivered,
      failed: row.failed,
      unknown: row.unknown,
      cancelled: row.cancelled,
    },
    sendAt: row.send_at,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    confirmedAt: row.confirmed_at,
    cancelledAt: row.cancelled_at,
  };
}
export async function listBatches(
  eventId: string,
  ownerId: string,
  kind: MessageBatchKind,
) {
  return (
    await batchRows('b.owner_id=? AND b.event_id=? AND b.kind=?', [
      ownerId,
      eventId,
      kind,
    ])
  ).map(summary);
}
export async function readBatch(
  eventId: string,
  ownerId: string,
  id: string,
  kind: MessageBatchKind,
): Promise<MessageBatch> {
  const [row] = await batchRows(
    'b.id=? AND b.owner_id=? AND b.event_id=? AND b.kind=?',
    [id, ownerId, eventId, kind],
  );
  if (!row) throw new ApiError('Message not found.', 404);
  const recipients = await database()
    .prepare(
      `SELECT id,recipient_type,recipient_id,recipient_revision,name,email,state,attention,accepted_at,delivered_at
       FROM event_message_recipients WHERE batch_id=? AND owner_id=? AND event_id=? ORDER BY created_at,lower(email),id`,
    )
    .bind(id, ownerId, eventId)
    .all();
  return {
    ...summary(row),
    preview: row.preview,
    excluded: row.excluded.map((value) => exclusionSchema.parse(value)),
    recipients: recipients.results.map((value) => {
      const r = recipientRowSchema.parse(value);
      return {
        id: r.id,
        type: r.recipient_type,
        recipientId: r.recipient_id,
        recipientRevision: r.recipient_revision,
        name: r.name,
        email: r.email,
        state: r.state,
        attention: r.attention,
        acceptedAt: r.accepted_at,
        deliveredAt: r.delivered_at,
      };
    }),
  };
}

/** Native confirmation only. No Chat or voice tool reaches this. */
export async function confirmEventBatch(
  eventId: string,
  id: string,
  input: unknown,
  kind: MessageBatchKind,
) {
  await ownedEvent(eventId, true);
  const value = batchDecisionSchema.parse(input),
    ownerId = requestUser().id;
  const config = requireEmailConfiguration();
  const [row] = await batchRows(
    'b.id=? AND b.owner_id=? AND b.event_id=? AND b.kind=?',
    [id, ownerId, eventId, kind],
  );
  if (!row) throw new ApiError('Message not found.', 404);
  // Payloads sealed for another key or sender domain could never be dispatched.
  if (
    row.state === 'review' &&
    (row.key_fingerprint !==
      (await emailKeyFingerprint(config.encryptionKey)) ||
      row.provider_domain_id !== config.domainId)
  )
    throw new ApiError('The email configuration changed. Review it again.', 409);
  try {
    await database()
      .prepare('SELECT irsal_confirm_event_message(?,?,?,?)')
      .bind(id, eventId, ownerId, value.revision)
      .run();
  } catch (error) {
    return guestWriteError(error);
  }
  return readBatch(eventId, ownerId, id, kind);
}
export async function cancelEventBatch(
  eventId: string,
  id: string,
  input: unknown,
  kind: MessageBatchKind,
) {
  await ownedEvent(eventId, true);
  const value = batchDecisionSchema.parse(input),
    ownerId = requestUser().id;
  await readBatch(eventId, ownerId, id, kind);
  try {
    await database()
      .prepare('SELECT irsal_cancel_event_message(?,?,?,?)')
      .bind(id, eventId, ownerId, value.revision)
      .run();
  } catch (error) {
    return guestWriteError(error);
  }
  return readBatch(eventId, ownerId, id, kind);
}

export function messageText(
  page: PublishedPage,
  message: string,
  publicUrl: string,
) {
  const title = oneLine(page.snapshot.title, 'Your event');
  return {
    subject: 'Message about ' + title,
    text: [title, message, emailWhenLine(page.snapshot), 'Event page: ' + publicUrl]
      .filter(Boolean)
      .join('\n\n'),
  };
}

export async function readEventMessages(
  eventId: string,
): Promise<MessageOverview> {
  await ownedEvent(eventId);
  const ownerId = requestUser().id;
  const counts = await database()
    .prepare(
      `SELECT a.audience,count(p.recipient_id) AS guests,count(p.recipient_id) FILTER (WHERE p.reason IS NULL) AS reachable
       FROM unnest(?::text[]) AS a(audience)
       LEFT JOIN LATERAL irsal_event_message_audience(?,?,a.audience) p ON true GROUP BY a.audience`,
    )
    .bind(messageAudiences, eventId, ownerId)
    .all();
  const audiences = Object.fromEntries(
    messageAudiences.map((a) => [a, { guests: 0, reachable: 0 }]),
  ) as MessageOverview['audiences'];
  for (const raw of counts.results) {
    const row = z
      .object({
        audience: z.enum(messageAudiences),
        guests: z.coerce.number().int(),
        reachable: z.coerce.number().int(),
      })
      .parse(raw);
    audiences[row.audience] = { guests: row.guests, reachable: row.reachable };
  }
  return {
    configuration: emailConfigurationDiagnostic(),
    audiences,
    items: await listBatches(eventId, ownerId, 'message'),
  };
}
export const readEventMessage = async (eventId: string, id: string) => {
  await ownedEvent(eventId);
  return readBatch(eventId, requestUser().id, id, 'message');
};

export async function reviewEventMessage(eventId: string, input: unknown) {
  await ownedEvent(eventId, true);
  const value = messageReviewSchema.parse(input),
    ownerId = requestUser().id;
  const requestHash = await emailDigest(
    JSON.stringify({ kind: 'message', ...value }),
  );
  const previous = await batchByRequest(eventId, ownerId, value.requestId);
  if (previous) {
    if (previous.request_hash !== requestHash || previous.kind !== 'message')
      throw new ApiError(
        'This message attempt changed. Start a new review.',
        409,
      );
    return readBatch(eventId, ownerId, previous.id, 'message');
  }
  const config = requireEmailConfiguration();
  checkSendAt(value.sendAt);
  const page = await publishedPage(eventId, ownerId);
  const rows = (
    await database()
      .prepare('SELECT * FROM irsal_event_message_audience(?,?,?)')
      .bind(eventId, ownerId, value.audience)
      .all()
  ).results.map((row) => audienceRowSchema.parse(row));
  const included = rows.filter((row) => !row.reason);
  if (!included.length)
    throw new ApiError('Nobody in this group has an email address.', 409);
  if (included.length > MESSAGE_RECIPIENT_LIMIT)
    throw new ApiError('Message up to 1,000 guests at a time.', 400);
  const content = messageText(
    page,
    value.message,
    publicEventUrl(config, page.slug),
  );
  const scope = { ownerId, eventId };
  const recipients = await Promise.all(
    included.map((row) =>
      sealRecipient(
        config,
        scope,
        {
          id: crypto.randomUUID(),
          recipient_type: row.recipient_type,
          recipient_id: row.recipient_id,
          recipient_revision: row.recipient_revision,
          name: row.name,
          email: row.email,
        },
        content,
      ),
    ),
  );
  return saveBatch(config, {
    id: crypto.randomUUID(),
    ownerId,
    eventId,
    kind: 'message',
    audience: value.audience,
    requestId: value.requestId,
    requestHash,
    pageRevision: page.revision,
    subject: content.subject,
    message: value.message,
    preview: content.text,
    excluded: rows
      .filter((row) => row.reason)
      .map((row) => ({
        type: row.recipient_type,
        id: row.recipient_id,
        name: row.name,
        email: row.email,
        reason: row.reason!,
      })),
    sendAt: value.sendAt,
    recipients,
  });
}
