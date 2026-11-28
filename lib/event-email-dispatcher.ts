import { z } from 'zod';
import { database } from './server';
import {
  emailConfiguration,
  providerEmailSchema,
  verifyEmailSender,
  sendProviderEmail,
  readProviderEmail,
} from './email-provider';
import {
  openEventEmail,
  emailDigest,
  emailKeyFingerprint,
} from './event-email-crypto';
import {
  emailPayloadContext,
  enqueueFulfilledOrderConfirmations,
} from './event-communication-store';
import { messagePayloadContext } from './event-message-store';

const claimedEmailSchema = z.object({
  id: z.string(),
  owner_id: z.string(),
  event_id: z.string(),
  recipient: z.string(),
  revision: z.coerce.number().int(),
  attempts: z.coerce.number().int(),
  sealed_payload: z.string(),
  payload_hash: z.string(),
  key_fingerprint: z.string(),
  provider_domain_id: z.string(),
  provider_id: z.string().nullable(),
  state: z.string(),
});
const liveSourceSql = `EXISTS(SELECT 1 FROM event_email_capabilities k
  JOIN event_registrations r ON r.event_id=k.event_id AND r.owner_id=k.owner_id
  JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id JOIN studio_users u ON u.id=r.owner_id
  LEFT JOIN event_guests g ON k.source_type='rsvp' AND g.id=k.source_id AND g.event_id=k.event_id AND g.owner_id=k.owner_id AND g.order_id IS NULL
  LEFT JOIN event_orders o ON k.source_type='order' AND o.id=k.source_id AND o.event_id=k.event_id AND o.owner_id=k.owner_id
  WHERE k.source_type=e.source_type AND k.source_id=e.source_id AND k.event_id=e.event_id AND k.owner_id=e.owner_id
    AND r.state<>'draft' AND r.revision=e.page_revision AND u.enabled=1 AND COALESCE((c.payload->>'archived')::boolean,false)=false
    AND COALESCE(g.email,o.email)=e.source_email AND COALESCE(g.revision,o.revision)=e.source_revision
    AND COALESCE(g.manage_hash,o.manage_hash)=k.manage_hash
    AND (g.id IS NOT NULL OR EXISTS(SELECT 1 FROM event_guests a WHERE a.order_id=o.id)))`;
// Message and Invite recipients: the batch is still live, the published page
// is the reviewed revision, and the guest or invitation is unchanged.
const liveMessageSql = `EXISTS(SELECT 1 FROM event_message_batches b
  JOIN event_registrations r ON r.event_id=b.event_id AND r.owner_id=b.owner_id
  JOIN campaigns c ON c.id=r.event_id AND c.owner_id=r.owner_id JOIN studio_users u ON u.id=r.owner_id
  WHERE b.id=e.batch_id AND b.event_id=e.event_id AND b.owner_id=e.owner_id AND b.state IN ('review','confirmed')
    AND r.state<>'draft' AND r.revision=b.page_revision AND u.enabled=1 AND COALESCE((c.payload->>'archived')::boolean,false)=false
    AND (EXISTS(SELECT 1 FROM event_guests g WHERE e.recipient_type='guest' AND g.id=e.recipient_id AND g.event_id=e.event_id
          AND g.owner_id=e.owner_id AND g.revision=e.recipient_revision AND g.email=e.email AND g.status<>'cancelled')
      OR EXISTS(SELECT 1 FROM event_invitations i WHERE e.recipient_type='invitation' AND i.id=e.recipient_id AND i.event_id=e.event_id
          AND i.owner_id=e.owner_id AND i.revision=e.recipient_revision AND i.email=e.email AND i.expires_at>now()
          AND i.status IN ('review','pending'))))`;

type Outbox = {
  table: 'event_email_outbox' | 'event_message_recipients';
  recipient: 'source_email' | 'email';
  live: string;
  context: (row: z.infer<typeof claimedEmailSchema>) => string;
  idempotency: string;
};
const outboxes: Outbox[] = [
  {
    table: 'event_email_outbox',
    recipient: 'source_email',
    live: liveSourceSql,
    context: (row) => emailPayloadContext(row.owner_id, row.event_id, row.id),
    idempotency: 'irsal-event-email/',
  },
  {
    table: 'event_message_recipients',
    recipient: 'email',
    live: liveMessageSql,
    context: (row) =>
      messagePayloadContext(row.owner_id, row.event_id, row.id),
    idempotency: 'irsal-event-message/',
  },
];

/** Cron entry point. It never reports provider acceptance as delivery. */
export async function dispatchEventCommunications(
  input: { limit?: number } = {},
) {
  const config = emailConfiguration();
  const result = {
    configured: config.enabled,
    senderVerified: false,
    queued: 0,
    accepted: 0,
    unknown: 0,
    rejected: 0,
    reconciled: 0,
  };
  if (!config.enabled) return result;
  const limit = Math.max(1, Math.min(50, Math.floor(input.limit ?? 20)));
  result.queued = await enqueueFulfilledOrderConfirmations(limit);
  const fingerprint = await emailKeyFingerprint(config.encryptionKey);

  for (const box of outboxes) {
    // Stop stale recipients before any provider request. Unconfirmed submissions
    // remain unconfirmed when their safe retry window ends.
    await database()
      .prepare(
        `UPDATE ${box.table} e SET state=CASE WHEN first_attempt_at IS NULL THEN 'cancelled' ELSE 'unknown' END,
         revision=revision+1,lease_until=NULL,next_attempt_at='infinity',
         attention=CASE WHEN first_attempt_at IS NULL THEN 'The registration or email review changed before sending.' ELSE 'Acceptance is unconfirmed. Automatic sending has stopped; check the provider before preparing another email.' END
       WHERE state IN ('review','queued','submitting','unknown') AND (lease_until IS NULL OR lease_until<now())
         AND (expires_at<=now() OR (first_attempt_at IS NOT NULL AND first_attempt_at<=now()-interval '23 hours') OR NOT ${box.live})
         AND next_attempt_at<>'infinity'::timestamptz`,
      )
      .run();

    // Sync only the original provider identity; a missing record proves nothing.
    const syncRows = await database()
      .prepare(
        `SELECT *,${box.recipient} AS recipient FROM ${box.table} WHERE provider_id IS NOT NULL AND state IN ('accepted','delivered')
       AND provider_domain_id=? AND key_fingerprint=? AND (checked_at IS NULL OR checked_at<now()-interval '5 minutes')
       AND accepted_at>now()-interval '30 days' ORDER BY checked_at NULLS FIRST,id LIMIT ?`,
      )
      .bind(config.domainId, fingerprint, limit)
      .all();
    for (const raw of syncRows.results) {
      const row = claimedEmailSchema.parse(raw);
      if (!row.provider_id) continue;
      try {
        const payload = providerEmailSchema.parse(
          JSON.parse(
            await openEventEmail(
              row.sealed_payload,
              config.encryptionKey,
              box.context(row),
            ),
          ),
        );
        const status = await readProviderEmail(config, row.provider_id);
        if (
          !status ||
          status.id !== row.provider_id ||
          status.subject !== payload.subject ||
          status.from.toLowerCase() !== payload.from.toLowerCase() ||
          status.to.length !== 1 ||
          status.to[0].toLowerCase() !== payload.to[0].toLowerCase()
        )
          continue;
        const state =
          status.last_event === 'complained'
            ? 'complained'
            : status.last_event === 'bounced'
              ? 'bounced'
              : ['failed', 'suppressed'].includes(status.last_event)
                ? 'failed'
                : ['delivered', 'opened', 'clicked'].includes(status.last_event)
                  ? 'delivered'
                  : row.state;
        const changed = await database()
          .prepare(
            `UPDATE ${box.table} SET state=?,revision=revision+1,checked_at=now(),
           delivered_at=CASE WHEN ?='delivered' THEN COALESCE(delivered_at,now()) ELSE delivered_at END,
           attention=CASE WHEN ? IN ('bounced','complained','failed') THEN 'The provider reported an email delivery problem.' ELSE '' END
           WHERE id=? AND revision=? AND provider_id=? RETURNING id`,
          )
          .bind(state, state, state, row.id, row.revision, row.provider_id)
          .first();
        if (changed) result.reconciled++;
      } catch {
        /* Keep the last known provider state on an unavailable read. */
      }
    }
  }

  result.senderVerified = await verifyEmailSender(config);
  if (!result.senderVerified) return result;
  for (const box of outboxes)
    for (let index = 0; index < limit; index++) {
      const raw = await database()
        .prepare(
          `UPDATE ${box.table} e SET state='submitting',revision=revision+1,attempts=attempts+1,
           first_attempt_at=COALESCE(first_attempt_at,now()),lease_until=now()+interval '2 minutes'
         WHERE id IN (SELECT e.id FROM ${box.table} e
           WHERE e.state IN ('queued','unknown','submitting') AND e.provider_id IS NULL
             AND e.provider_domain_id=? AND e.key_fingerprint=? AND e.next_attempt_at<=now() AND e.send_at<=now()
             AND (e.lease_until IS NULL OR e.lease_until<now()) AND e.expires_at>now()
             AND (e.first_attempt_at IS NULL OR e.first_attempt_at>now()-interval '23 hours') AND ${box.live}
           ORDER BY e.next_attempt_at,e.id LIMIT 1 FOR UPDATE OF e SKIP LOCKED)
         RETURNING e.*,e.${box.recipient} AS recipient`,
        )
        .bind(config.domainId, fingerprint)
        .first();
      if (!raw) break;
      const row = claimedEmailSchema.parse(raw);
      let outcome: Awaited<ReturnType<typeof sendProviderEmail>>;
      try {
        const bytes = await openEventEmail(
          row.sealed_payload,
          config.encryptionKey,
          box.context(row),
        );
        const payload = providerEmailSchema.parse(JSON.parse(bytes));
        if (
          payload.from !== config.from ||
          payload.to[0] !== row.recipient ||
          (await emailDigest(bytes)) !== row.payload_hash
        )
          throw Error('Canonical email identity changed.');
        const current = await database()
          .prepare(
            `UPDATE ${box.table} e SET lease_until=now()+interval '2 minutes'
             WHERE e.id=? AND e.revision=? AND e.state='submitting' AND e.provider_id IS NULL
               AND e.lease_until>now() AND e.expires_at>now() AND e.send_at<=now()
               AND e.first_attempt_at>now()-interval '23 hours' AND ${box.live}
             RETURNING e.id`,
          )
          .bind(row.id, row.revision)
          .first();
        if (!current) {
          await database()
            .prepare(
              `UPDATE ${box.table} SET state=?,revision=revision+1,lease_until=NULL,
               next_attempt_at='infinity',attention=? WHERE id=? AND revision=? AND state='submitting'`,
            )
            .bind(
              row.attempts === 1 ? 'cancelled' : 'unknown',
              row.attempts === 1
                ? 'The registration or email review changed before sending.'
                : 'An earlier submission remains unconfirmed. Automatic sending has stopped; check the provider.',
              row.id,
              row.revision,
            )
            .run();
          continue;
        }
        outcome = await sendProviderEmail(
          config,
          payload,
          box.idempotency + row.id,
        );
      } catch {
        outcome = {
          kind: 'rejected',
          reason:
            'The original email payload could not be verified. No new request was made.',
        };
      }
      if (outcome.kind === 'rejected' && row.attempts > 1)
        outcome = {
          kind: 'unknown',
          reason:
            'An earlier submission remains unconfirmed. Check the provider before preparing another email.',
        };
      const state =
        outcome.kind === 'accepted'
          ? 'accepted'
          : outcome.kind === 'unknown'
            ? 'unknown'
            : 'failed';
      const updated = await database()
        .prepare(
          `UPDATE ${box.table} SET state=?,provider_id=?,revision=revision+1,lease_until=NULL,
         accepted_at=CASE WHEN ?='accepted' THEN now() ELSE accepted_at END,attention=?,
         next_attempt_at=now()+interval '5 minutes'
         WHERE id=? AND revision=? AND state='submitting' RETURNING id`,
        )
        .bind(
          state,
          outcome.kind === 'accepted' ? outcome.id : null,
          state,
          outcome.kind === 'accepted' ? '' : outcome.reason,
          row.id,
          row.revision,
        )
        .first();
      if (updated) {
        if (outcome.kind === 'accepted') result.accepted++;
        else if (outcome.kind === 'unknown') result.unknown++;
        else result.rejected++;
      }
    }
  return result;
}
