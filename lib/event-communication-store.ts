import { z } from 'zod';
import { database } from './server';
import { ApiError } from './http-security';
import { requestUser } from './request-user';
import { ownedEvent, guestWriteError } from './event-operations-store';
import {
  communicationReviewSchema,
  communicationSubmitSchema,
  communicationCancelSchema,
  communicationRecoverySchema,
  communicationSourceSchema,
  communicationStateSchema,
  communicationPurposeSchema,
  communicationText,
  emailScheduleShape,
  type CommunicationReceipt,
  type CommunicationSource,
  type CommunicationPurpose,
} from './event-communications';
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
  openEventEmail,
} from './event-email-crypto';

const snapshotSchema = z.object({
  title: z.string().default('Event'),
  date: z.string().default(''),
  time: z.string().default(''),
  venue: z.string().default(''),
  ...emailScheduleShape,
});
const sourceRecordSchema = z.object({
  source_id: z.string(),
  event_id: z.string(),
  owner_id: z.string(),
  revision: z.coerce.number().int(),
  email: z.email(),
  manage_hash: z.string(),
  slug: z.string(),
  snapshot: snapshotSchema,
  sealed_token: z.string(),
  key_fingerprint: z.string(),
});
const timestampSchema = z
  .union([z.date(), z.string()])
  .transform((v) => new Date(v).toISOString());
const mailRecordSchema = z.object({
  id: z.string(),
  owner_id: z.string(),
  event_id: z.string(),
  revision: z.coerce.number().int(),
  source_type: communicationSourceSchema,
  source_id: z.string(),
  source_revision: z.coerce.number().int(),
  page_revision: z.coerce.number().int(),
  source_email: z.string(),
  purpose: communicationPurposeSchema,
  state: communicationStateSchema,
  subject: z.string(),
  preview: z.string(),
  request_hash: z.string(),
  created_at: timestampSchema,
  accepted_at: timestampSchema.nullable(),
  delivered_at: timestampSchema.nullable(),
  attention: z.string(),
  send_at: timestampSchema,
});
export type PreparedReceiptEmail = {
  source: CommunicationSource;
  sourceId: string;
  eventId: string;
  ownerId: string;
  manageToken: string;
  requestId: string;
  requestHash: string;
  snapshot: unknown;
  slug: string;
  enqueue?: boolean;
};
const sourceTable = (source: CommunicationSource) =>
  source === 'rsvp' ? 'event_guests' : 'event_orders';
const sourceCondition = (source: CommunicationSource) =>
  source === 'rsvp'
    ? 's.order_id IS NULL'
    : 'EXISTS(SELECT 1 FROM event_guests g WHERE g.order_id=s.id)';
const capabilityContext = (
  v: {
    ownerId: string;
    eventId: string;
    source: CommunicationSource;
    sourceId: string;
  },
  hash: string,
) =>
  [
    'event-email-capability:v1',
    v.ownerId,
    v.eventId,
    v.source,
    v.sourceId,
    hash,
  ].join(':');
export const emailPayloadContext = (
  ownerId: string,
  eventId: string,
  id: string,
) => ['event-email-payload:v1', ownerId, eventId, id].join(':');

function requireEmailConfiguration() {
  const config = emailConfiguration();
  if (!config.enabled)
    throw new ApiError(
      'Attendee email is not configured. No email was queued.',
      503,
    );
  return config;
}
function receipt(row: z.infer<typeof mailRecordSchema>): CommunicationReceipt {
  return {
    id: row.id,
    revision: row.revision,
    source: row.source_type,
    sourceId: row.source_id,
    sourceRevision: row.source_revision,
    pageRevision: row.page_revision,
    purpose: row.purpose,
    recipient: row.source_email,
    subject: row.subject,
    preview: row.preview,
    state: row.state,
    createdAt: row.created_at,
    acceptedAt: row.accepted_at,
    deliveredAt: row.delivered_at,
    attention: row.attention,
    sendAt: row.send_at,
  };
}
async function readMail(eventId: string, ownerId: string, id: string) {
  const row = await database()
    .prepare(
      'SELECT * FROM event_email_outbox WHERE id=? AND event_id=? AND owner_id=?',
    )
    .bind(id, eventId, ownerId)
    .first();
  if (!row) throw new ApiError('Email review not found.', 404);
  return mailRecordSchema.parse(row);
}
async function savedSource(
  source: CommunicationSource,
  sourceId: string,
  eventId: string,
  ownerId: string,
) {
  const row = await database()
    .prepare(
      `SELECT s.id AS source_id,s.event_id,s.owner_id,s.revision,s.email,s.manage_hash,r.slug,r.snapshot,k.sealed_token,k.key_fingerprint
     FROM ${sourceTable(source)} s JOIN event_registrations r ON r.event_id=s.event_id AND r.owner_id=s.owner_id
     JOIN event_email_capabilities k ON k.source_type=? AND k.source_id=s.id AND k.event_id=s.event_id AND k.owner_id=s.owner_id AND k.manage_hash=s.manage_hash
     WHERE s.id=? AND s.event_id=? AND s.owner_id=? AND ${sourceCondition(source)}`,
    )
    .bind(source, sourceId, eventId, ownerId)
    .first();
  if (!row)
    throw new ApiError(
      'The original email confirmation is unavailable for this registration.',
      409,
    );
  return sourceRecordSchema.parse(row);
}
async function privateToken(
  source: CommunicationSource,
  row: z.infer<typeof sourceRecordSchema>,
  config: EmailConfiguration,
) {
  if (row.key_fingerprint !== (await emailKeyFingerprint(config.encryptionKey)))
    throw new ApiError(
      'The original confirmation needs its original encryption key.',
      503,
    );
  const token = await openEventEmail(
    row.sealed_token,
    config.encryptionKey,
    capabilityContext(
      {
        ownerId: row.owner_id,
        eventId: row.event_id,
        source,
        sourceId: row.source_id,
      },
      row.manage_hash,
    ),
  );
  if (
    !/^[a-f0-9]{64}$/.test(token) ||
    (await emailDigest(token)) !== row.manage_hash
  )
    throw new ApiError('The original confirmation could not be verified.', 503);
  return token;
}
async function preparedOutbox(
  input: {
    id: string;
    source: CommunicationSource;
    sourceId: string;
    ownerId: string;
    eventId: string;
    email: string;
    token: string;
    snapshot: unknown;
    slug: string;
    purpose: CommunicationPurpose;
    message?: string;
    requestId: string;
    requestHash: string;
    state: 'review' | 'queued';
    sourceRevision?: number;
    sendAt?: string | null;
  },
  config: EmailConfiguration,
) {
  const snapshot = snapshotSchema.parse(input.snapshot);
  const publicUrl = config.origin + '/e/' + encodeURIComponent(input.slug);
  const content = communicationText({
    ...input,
    snapshot,
    publicUrl,
    privateUrl:
      publicUrl +
      (input.source === 'rsvp' ? '#confirmation=' : '#order=') +
      input.token,
  });
  const preview = communicationText({
    ...input,
    snapshot,
    publicUrl,
    privateUrl: '[private confirmation link]',
  }).text;
  const payload = JSON.stringify(
    providerEmailSchema.parse({
      from: config.from,
      to: [input.email],
      ...content,
    }),
  );
  const sealed = await sealEventEmail(
    payload,
    config.encryptionKey,
    emailPayloadContext(input.ownerId, input.eventId, input.id),
  );
  const statement = database()
    .prepare(
      `INSERT INTO event_email_outbox(id,owner_id,event_id,source_type,source_id,source_revision,page_revision,source_email,request_id,request_hash,purpose,state,subject,preview,sealed_payload,payload_hash,key_fingerprint,provider_domain_id,expires_at,send_at)
     SELECT ?,s.owner_id,s.event_id,?,s.id,s.revision,r.revision,s.email,?,?,?,?,?,?,?,?,?,?,now()+?::interval,COALESCE(?::timestamptz,now())
     FROM ${sourceTable(input.source)} s JOIN event_registrations r ON r.event_id=s.event_id AND r.owner_id=s.owner_id
     JOIN event_email_capabilities k ON k.source_type=? AND k.source_id=s.id AND k.event_id=s.event_id AND k.owner_id=s.owner_id AND k.manage_hash=s.manage_hash
     WHERE s.id=? AND s.event_id=? AND s.owner_id=? AND s.email=? AND ${sourceCondition(input.source)}
       AND (?::integer IS NULL OR s.revision=?::integer)
       AND r.snapshot @> ?::jsonb
     ON CONFLICT(owner_id,event_id,request_id) DO NOTHING RETURNING id`,
    )
    .bind(
      input.id,
      input.source,
      input.requestId,
      input.requestHash,
      input.purpose,
      input.state,
      content.subject,
      preview,
      sealed,
      await emailDigest(payload),
      await emailKeyFingerprint(config.encryptionKey),
      config.domainId,
      input.state === 'review' ? '30 minutes' : '1 day',
      input.sendAt ?? null,
      input.source,
      input.sourceId,
      input.eventId,
      input.ownerId,
      input.email,
      input.sourceRevision ?? null,
      input.sourceRevision ?? null,
      JSON.stringify(snapshot),
    );
  return statement;
}

/** Append these statements to the reservation transaction, never after committing it. */
export async function prepareReceiptEmailStatements(
  input: PreparedReceiptEmail & { email: string },
) {
  const config = emailConfiguration();
  if (!config.enabled) return [];
  if (!/^[a-f0-9]{64}$/.test(input.manageToken))
    throw new ApiError('Invalid confirmation capability.');
  const hash = await emailDigest(input.manageToken);
  const sealed = await sealEventEmail(
    input.manageToken,
    config.encryptionKey,
    capabilityContext(input, hash),
  );
  const statement = database()
    .prepare(
      `INSERT INTO event_email_capabilities(source_type,source_id,event_id,owner_id,guest_id,order_id,manage_hash,sealed_token,key_fingerprint)
     SELECT ?,s.id,s.event_id,s.owner_id,?,?,s.manage_hash,?,? FROM ${sourceTable(input.source)} s
     WHERE s.id=? AND s.event_id=? AND s.owner_id=? AND s.manage_hash=?
     ON CONFLICT(source_type,source_id) DO NOTHING`,
    )
    .bind(
      input.source,
      input.source === 'rsvp' ? input.sourceId : null,
      input.source === 'order' ? input.sourceId : null,
      sealed,
      await emailKeyFingerprint(config.encryptionKey),
      input.sourceId,
      input.eventId,
      input.ownerId,
      hash,
    );
  if (input.enqueue === false) return [statement];
  return [
    statement,
    await preparedOutbox(
      {
        ...input,
        id: crypto.randomUUID(),
        token: input.manageToken,
        purpose: 'confirmation',
        state: 'queued',
        requestId: 'confirmation/' + input.source + '/' + input.sourceId,
        requestHash: await emailDigest(
          'confirmation/' +
            input.source +
            '/' +
            input.sourceId +
            '/' +
            input.requestHash,
        ),
      },
      config,
    ),
  ];
}

export async function readEventCommunications(eventId: string) {
  await ownedEvent(eventId);
  const rows = await database()
    .prepare(
      'SELECT * FROM event_email_outbox WHERE event_id=? AND owner_id=? ORDER BY created_at DESC,id DESC LIMIT 100',
    )
    .bind(eventId, requestUser().id)
    .all();
  return {
    configuration: emailConfigurationDiagnostic(),
    items: rows.results.map((row) => receipt(mailRecordSchema.parse(row))),
  };
}
export async function reviewEventCommunication(
  eventId: string,
  input: unknown,
) {
  await ownedEvent(eventId, true);
  const value = communicationReviewSchema.parse(input),
    ownerId = requestUser().id;
  const hash = await emailDigest(JSON.stringify(value));
  const previous = await database()
    .prepare(
      'SELECT * FROM event_email_outbox WHERE owner_id=? AND event_id=? AND request_id=?',
    )
    .bind(ownerId, eventId, value.requestId)
    .first();
  if (previous) {
    const mail = mailRecordSchema.parse(previous);
    if (mail.request_hash !== hash)
      throw new ApiError(
        'This communication attempt changed. Start a new review.',
        409,
      );
    return receipt(mail);
  }
  const config = requireEmailConfiguration();
  if (value.sendAt && (Date.parse(value.sendAt) <= Date.now() || Date.parse(value.sendAt) > Date.now() + 366 * 86400000))
    throw new ApiError('Choose a future send time within one year.', 400);
  const row = await savedSource(value.source, value.sourceId, eventId, ownerId);
  if (row.revision !== value.sourceRevision)
    throw new ApiError(
      'The registration changed. Reload it before reviewing email.',
      409,
    );
  const token = await privateToken(value.source, row, config),
    id = crypto.randomUUID();
  const statement = await preparedOutbox(
    {
      ...value,
      id,
      eventId,
      ownerId,
      email: row.email,
      token,
      snapshot: row.snapshot,
      slug: row.slug,
      requestHash: hash,
      state: 'review',
      sourceRevision: value.sourceRevision,
    },
    config,
  );
  try {
    await statement.run();
  } catch (error) {
    return guestWriteError(error);
  }
  const saved = await database()
    .prepare(
      'SELECT * FROM event_email_outbox WHERE owner_id=? AND event_id=? AND request_id=?',
    )
    .bind(ownerId, eventId, value.requestId)
    .first();
  if (!saved || mailRecordSchema.parse(saved).request_hash !== hash)
    throw new ApiError(
      'The registration changed. Reload it before reviewing email.',
      409,
    );
  return receipt(mailRecordSchema.parse(saved));
}
export async function submitEventCommunication(
  eventId: string,
  input: unknown,
) {
  await ownedEvent(eventId, true);
  const value = communicationSubmitSchema.parse(input),
    ownerId = requestUser().id;
  requireEmailConfiguration();
  try {
    await database()
      .prepare('SELECT irsal_submit_event_email(?,?,?,?)')
      .bind(value.reviewId, eventId, ownerId, value.revision)
      .run();
  } catch (error) {
    return guestWriteError(error);
  }
  return receipt(await readMail(eventId, ownerId, value.reviewId));
}

export const recoveryMessage =
  'If a saved confirmation is available for that email, it will be sent to the registered address.';
export async function cancelEventCommunication(eventId: string, id: string, input: unknown) {
  await ownedEvent(eventId, true);
  const value = communicationCancelSchema.parse(input), ownerId = requestUser().id;
  try {
    await database().prepare('SELECT irsal_cancel_event_email(?,?,?,?)').bind(id,eventId,ownerId,value.revision).run();
  } catch (error) { return guestWriteError(error); }
  return receipt(await readMail(eventId,ownerId,id));
}
/** Public responses never reveal whether the event, recipient or receipt exists. */
export async function recoverEventConfirmation(slug: string, input: unknown) {
  const value = communicationRecoverySchema.parse(input),
    config = emailConfiguration();
  if (!config.enabled) return { message: recoveryMessage };
  const rows = await database()
    .prepare(
      `SELECT k.source_type,k.source_id,k.event_id,k.owner_id FROM event_email_capabilities k
     JOIN event_registrations r ON r.event_id=k.event_id AND r.owner_id=k.owner_id
     JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id JOIN studio_users u ON u.id=r.owner_id
     LEFT JOIN event_guests g ON k.source_type='rsvp' AND g.id=k.source_id
     LEFT JOIN event_orders o ON k.source_type='order' AND o.id=k.source_id
     WHERE (r.slug=? OR r.event_id=(SELECT event_id FROM event_link_aliases WHERE slug=?)) AND r.state<>'draft' AND u.enabled=1
       AND COALESCE((c.payload->>'archived')::boolean,false)=false
       AND lower(COALESCE(g.email,o.email))=?
       AND (g.status<>'cancelled' OR EXISTS(SELECT 1 FROM event_guests a WHERE a.order_id=o.id AND a.status<>'cancelled'))
     ORDER BY k.created_at DESC LIMIT 1`,
    )
    .bind(slug, slug, value.email)
    .all();
  for (const candidate of rows.results) {
    try {
      const identity = z
        .object({
          source_type: communicationSourceSchema,
          source_id: z.string(),
          event_id: z.string(),
          owner_id: z.string(),
        })
        .parse(candidate);
      const row = await savedSource(
        identity.source_type,
        identity.source_id,
        identity.event_id,
        identity.owner_id,
      );
      const token = await privateToken(identity.source_type, row, config);
      await (
        await preparedOutbox(
          {
            id: crypto.randomUUID(),
            source: identity.source_type,
            sourceId: row.source_id,
            ownerId: row.owner_id,
            eventId: row.event_id,
            email: row.email,
            token,
            snapshot: row.snapshot,
            slug: row.slug,
            purpose: 'confirmation',
            requestId: 'recovery/' + value.requestId,
            requestHash: await emailDigest(JSON.stringify(value)),
            state: 'queued',
            sourceRevision: row.revision,
          },
          config,
        )
      ).run();
    } catch {
      /* The same generic response covers unavailable historical capabilities. */
    }
  }
  return { message: recoveryMessage };
}

/** Reconcile the payment/commit crash gap using only encrypted original capabilities. */
export async function enqueueFulfilledOrderConfirmations(limit = 20) {
  if (!emailConfiguration().enabled) return 0;
  const rows = await database()
    .prepare(
      `SELECT k.source_id,k.event_id,k.owner_id FROM event_email_capabilities k
     JOIN event_orders o ON o.id=k.source_id AND o.event_id=k.event_id AND o.owner_id=k.owner_id
     JOIN event_payments p ON p.order_id=o.id AND p.fulfilled AND p.state='paid'
     JOIN campaigns c ON c.id=k.event_id AND c.owner_id=k.owner_id JOIN studio_users u ON u.id=k.owner_id
     WHERE k.source_type='order' AND u.enabled=1 AND COALESCE((c.payload->>'archived')::boolean,false)=false
       AND EXISTS(SELECT 1 FROM event_guests g WHERE g.order_id=o.id)
       AND NOT EXISTS(SELECT 1 FROM event_email_outbox e WHERE e.owner_id=k.owner_id AND e.event_id=k.event_id AND e.request_id='confirmation/order/'||k.source_id)
     ORDER BY k.created_at,k.source_id LIMIT ?`,
    )
    .bind(Math.max(1, Math.min(50, Math.floor(limit))))
    .all();
  let queued = 0;
  const config = emailConfiguration();
  for (const candidate of rows.results) {
    const identity = z
      .object({
        source_id: z.string(),
        event_id: z.string(),
        owner_id: z.string(),
      })
      .parse(candidate);
    try {
      const row = await savedSource(
        'order',
        identity.source_id,
        identity.event_id,
        identity.owner_id,
      );
      const result = await (
        await preparedOutbox(
          {
            id: crypto.randomUUID(),
            source: 'order',
            sourceId: row.source_id,
            ownerId: row.owner_id,
            eventId: row.event_id,
            email: row.email,
            token: await privateToken('order', row, config),
            snapshot: row.snapshot,
            slug: row.slug,
            purpose: 'confirmation',
            requestId: 'confirmation/order/' + row.source_id,
            requestHash: await emailDigest('fulfilled/order/' + row.source_id),
            state: 'queued',
            sourceRevision: row.revision,
          },
          config,
        )
      ).run();
      queued += result.meta.changes;
    } catch {
      /* A missing key never creates a replacement private capability. */
    }
  }
  return queued;
}
