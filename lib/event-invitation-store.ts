import { z } from 'zod';
import { database } from './server';
import { ApiError } from './http-security';
import { requestUser } from './request-user';
import { ownedEvent } from './event-operations-store';
import { communicationStateSchema, emailWhenLine } from './event-communications';
import {
  invitationReviewSchema,
  invitationTokenSchema,
  publicInvitationAcceptSchema,
  publicInvitationDeclineSchema,
  publicInvitationReadSchema,
  type InvitationCandidate,
  type InvitationOverview,
  type InvitedPerson,
  type MessageExclusion,
} from './event-messages';
import { emailConfigurationDiagnostic } from './email-provider';
import { emailDigest } from './event-email-crypto';
import {
  batchByRequest,
  checkSendAt,
  listBatches,
  oneLine,
  publicEventUrl,
  publishedPage,
  readBatch,
  requireEmailConfiguration,
  saveBatch,
  sealRecipient,
  MESSAGE_RECIPIENT_LIMIT,
  type PublishedPage,
} from './event-message-store';
import {
  publicRegistration,
  registerEventGuest,
} from './event-registration-store';
import type {
  PublicInvitation,
  PublicInvitationAcceptance,
} from './event-invitation-client';

const timestampSchema = z
  .union([z.date(), z.string()])
  .transform((v) => new Date(v).toISOString());
const invitationRowSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  email: z.string(),
  name: z.string(),
  inviter_name: z.string(),
  note: z.string(),
  status: z.enum(['review', 'pending', 'accepted', 'declined', 'cancelled']),
  response_request_id: z.string().nullable(),
  invited_at: timestampSchema.nullable(),
  responded_at: timestampSchema.nullable(),
  expires_at: timestampSchema,
});
type InvitationRow = z.infer<typeof invitationRowSchema>;
const unavailable = () =>
  new ApiError('This invitation is unavailable.', 404);
const expired = (row: InvitationRow) =>
  row.status === 'pending' && Date.parse(row.expires_at) <= Date.now();

function invitationText(
  page: PublishedPage,
  inviter: string,
  note: string,
  link: string,
) {
  const title = oneLine(page.snapshot.title, 'an event');
  return {
    subject: oneLine(inviter + ' invited you to ' + title, 'Invitation', 200),
    text: [
      inviter + ' invited you to ' + title + '.',
      note ? '“' + note + '”' : '',
      emailWhenLine(page.snapshot),
      'Accept or decline: ' + link,
      'This invitation link is for you. Please keep it to yourself.',
    ]
      .filter(Boolean)
      .join('\n\n'),
  };
}
const randomToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

export async function readEventInvitations(
  eventId: string,
): Promise<InvitationOverview> {
  await ownedEvent(eventId);
  const ownerId = requestUser().id;
  const invited = await database()
    .prepare(
      `SELECT i.*,m.state AS delivery FROM event_invitations i
       LEFT JOIN event_message_recipients m ON m.batch_id=i.batch_id AND m.recipient_type='invitation' AND m.recipient_id=i.id
       WHERE i.event_id=? AND i.owner_id=? AND i.status IN ('pending','accepted','declined')
       ORDER BY i.invited_at DESC,i.id LIMIT 1000`,
    )
    .bind(eventId, ownerId)
    .all();
  // Past guests and earlier invitees from this organization's other events.
  const candidates = await database()
    .prepare(
      `WITH here AS (SELECT group_id FROM campaigns WHERE id=? AND owner_id=?),
       people AS (
         SELECT g.email,g.name,'past_guest' AS source,g.created_at FROM event_guests g
         JOIN campaigns c ON c.id=g.event_id AND c.owner_id=g.owner_id
         WHERE g.owner_id=? AND g.event_id<>? AND c.group_id=(SELECT group_id FROM here) AND g.email<>'' AND g.status<>'cancelled'
         UNION ALL
         SELECT i.email,i.name,'contact',i.created_at FROM event_invitations i
         JOIN campaigns c ON c.id=i.event_id AND c.owner_id=i.owner_id
         WHERE i.owner_id=? AND i.event_id<>? AND c.group_id=(SELECT group_id FROM here) AND i.status IN ('pending','accepted','declined'))
       SELECT DISTINCT ON (lower(p.email)) lower(p.email) AS email,p.name,p.source FROM people p
       WHERE NOT EXISTS(SELECT 1 FROM event_guests g WHERE g.event_id=? AND lower(g.email)=lower(p.email) AND g.status<>'cancelled')
         AND NOT EXISTS(SELECT 1 FROM event_invitations i WHERE i.event_id=? AND lower(i.email)=lower(p.email) AND i.status IN ('pending','accepted','declined'))
       ORDER BY lower(p.email),(p.source='past_guest') DESC,p.created_at DESC LIMIT 1000`,
    )
    .bind(
      eventId,
      ownerId,
      ownerId,
      eventId,
      ownerId,
      eventId,
      eventId,
      eventId,
    )
    .all();
  return {
    configuration: emailConfigurationDiagnostic(),
    invited: invited.results.map((raw): InvitedPerson => {
      const row = invitationRowSchema
        .extend({ delivery: communicationStateSchema.nullable() })
        .parse(raw);
      return {
        id: row.id,
        email: row.email,
        name: row.name,
        status: expired(row)
          ? 'expired'
          : (row.status as InvitedPerson['status']),
        invitedAt: row.invited_at!,
        respondedAt: row.responded_at,
        delivery: row.delivery,
      };
    }),
    candidates: candidates.results.map(
      (raw): InvitationCandidate =>
        z
          .object({
            email: z.string(),
            name: z.string(),
            source: z.enum(['past_guest', 'contact']),
          })
          .parse(raw),
    ),
    items: await listBatches(eventId, ownerId, 'invitation'),
  };
}
export const readEventInvitationBatch = async (eventId: string, id: string) => {
  await ownedEvent(eventId);
  return readBatch(eventId, requestUser().id, id, 'invitation');
};

export async function reviewEventInvitations(eventId: string, input: unknown) {
  await ownedEvent(eventId, true);
  const value = invitationReviewSchema.parse(input),
    ownerId = requestUser().id;
  const requestHash = await emailDigest(
    JSON.stringify({ kind: 'invitation', ...value }),
  );
  const previous = await batchByRequest(eventId, ownerId, value.requestId);
  if (previous) {
    if (previous.request_hash !== requestHash || previous.kind !== 'invitation')
      throw new ApiError(
        'This invitation attempt changed. Start a new review.',
        409,
      );
    return readBatch(eventId, ownerId, previous.id, 'invitation');
  }
  const config = requireEmailConfiguration();
  checkSendAt(value.sendAt);
  const page = await publishedPage(eventId, ownerId);
  if (page.state !== 'open')
    throw new ApiError('Open registration before inviting guests.', 409);
  const emails = [...new Set(value.people.map((p) => p.email))];
  const known = await database()
    .prepare(
      `SELECT lower(email) AS email,'already_registered' AS reason FROM event_guests
         WHERE event_id=? AND owner_id=? AND status<>'cancelled' AND lower(email)=ANY(?::text[])
       UNION ALL
       SELECT lower(email),CASE WHEN status='declined' THEN 'declined' ELSE 'already_invited' END FROM event_invitations
         WHERE event_id=? AND owner_id=? AND status IN ('pending','accepted','declined') AND lower(email)=ANY(?::text[])`,
    )
    .bind(eventId, ownerId, emails, eventId, ownerId, emails)
    .all();
  const reasons = new Map<string, MessageExclusion['reason']>();
  for (const raw of known.results) {
    const row = z
      .object({
        email: z.string(),
        reason: z.enum(['already_registered', 'already_invited', 'declined']),
      })
      .parse(raw);
    if (!reasons.has(row.email)) reasons.set(row.email, row.reason);
  }
  const seen = new Set<string>(),
    excluded: MessageExclusion[] = [],
    people: typeof value.people = [];
  for (const person of value.people) {
    const reason = seen.has(person.email)
      ? 'duplicate_email'
      : reasons.get(person.email);
    seen.add(person.email);
    if (reason)
      excluded.push({ type: 'person', id: null, ...person, reason });
    else people.push(person);
  }
  if (!people.length)
    throw new ApiError('Everyone chosen is already invited or registered.', 409);
  if (people.length > MESSAGE_RECIPIENT_LIMIT)
    throw new ApiError('Invite up to 1,000 people at a time.', 400);
  const inviter = oneLine(
    page.snapshot.organizer || page.organization || '',
    'The host',
    200,
  );
  const batchId = crypto.randomUUID(),
    scope = { ownerId, eventId },
    publicUrl = publicEventUrl(config, page.slug);
  const prepared = await Promise.all(
    people.map(async (person) => {
      const token = randomToken(),
        invitationId = crypto.randomUUID();
      return {
        invitation: {
          id: invitationId,
          email: person.email,
          name: person.name,
          token_hash: await emailDigest(token),
        },
        recipient: await sealRecipient(
          config,
          scope,
          {
            id: crypto.randomUUID(),
            recipient_type: 'invitation',
            recipient_id: invitationId,
            recipient_revision: 1,
            name: person.name,
            email: person.email,
          },
          invitationText(
            page,
            inviter,
            value.note,
            publicUrl + '#invitation=' + token,
          ),
        ),
      };
    }),
  );
  const sample = invitationText(
    page,
    inviter,
    value.note,
    publicUrl + '#invitation=[private invitation link]',
  );
  const invitations = database()
    .prepare(
      `INSERT INTO event_invitations(id,owner_id,event_id,batch_id,email,name,inviter_name,note,token_hash,expires_at)
       SELECT x.id,b.owner_id,b.event_id,b.id,x.email,x.name,?,?,x.token_hash,
         COALESCE(LEAST((r.snapshot->>'endsAt')::timestamptz,now()+interval '90 days'),now()+interval '90 days')
       FROM event_message_batches b JOIN event_registrations r ON r.event_id=b.event_id AND r.owner_id=b.owner_id
       CROSS JOIN jsonb_to_recordset(?::jsonb) AS x(id text,email text,name text,token_hash text)
       WHERE b.id=? AND b.owner_id=? AND b.event_id=?`,
    )
    .bind(
      inviter,
      value.note,
      JSON.stringify(prepared.map((p) => p.invitation)),
      batchId,
      ownerId,
      eventId,
    );
  return saveBatch(config, {
    id: batchId,
    ownerId,
    eventId,
    kind: 'invitation',
    audience: null,
    requestId: value.requestId,
    requestHash,
    pageRevision: page.revision,
    subject: sample.subject,
    message: value.note,
    preview: sample.text,
    excluded,
    sendAt: value.sendAt,
    recipients: prepared.map((p) => p.recipient),
    before: [invitations],
  });
}

/** Wrong, foreign and malformed tokens all receive the same refusal. */
async function heldInvitation(slug: string, token: unknown) {
  const parsed = invitationTokenSchema.safeParse(token);
  if (!parsed.success) throw unavailable();
  let eventId: string;
  try {
    eventId = String((await publicRegistration(slug)).event_id);
  } catch {
    throw unavailable();
  }
  const row = await database()
    .prepare(
      `SELECT * FROM event_invitations WHERE event_id=? AND token_hash=? AND status IN ('pending','accepted','declined')`,
    )
    .bind(eventId, await emailDigest(parsed.data))
    .first();
  if (!row) throw unavailable();
  return invitationRowSchema.parse(row);
}
const tokenOf = (input: unknown) =>
  input && typeof input === 'object' && 'token' in input
    ? (input as { token: unknown }).token
    : null;
function publicView(row: InvitationRow): PublicInvitation {
  return {
    status: expired(row)
      ? 'expired'
      : (row.status as PublicInvitation['status']),
    inviterName: row.inviter_name,
    note: row.note || null,
    guestName: row.name || null,
  };
}
export async function readPublicInvitation(slug: string, input: unknown) {
  const row = await heldInvitation(slug, tokenOf(input));
  publicInvitationReadSchema.parse(input);
  return publicView(row);
}
export async function acceptPublicInvitation(
  slug: string,
  input: unknown,
): Promise<PublicInvitationAcceptance> {
  const row = await heldInvitation(slug, tokenOf(input));
  const value = publicInvitationAcceptSchema.parse(input);
  const replay =
    row.status === 'accepted' && row.response_request_id === value.requestId;
  if (!replay && (row.status !== 'pending' || expired(row)))
    throw unavailable();
  const name = value.name || row.name;
  if (!name) throw new ApiError('Add your name to accept.', 400);
  const registration = await registerEventGuest(
    slug,
    {
      requestId: value.requestId,
      manageToken: value.manageToken,
      name,
      email: row.email,
      partySize: 1,
      website: '',
      ticketId: value.ticketId,
      answers: value.answers,
      trackingSource: 'invitation',
    },
    [
      database()
        .prepare('SELECT irsal_accept_event_invitation(?,?,?)')
        .bind(row.id, row.event_id, value.requestId),
    ],
  );
  return {
    invitation: publicView(await heldInvitation(slug, value.token)),
    registration,
  };
}
export async function declinePublicInvitation(slug: string, input: unknown) {
  const row = await heldInvitation(slug, tokenOf(input));
  const value = publicInvitationDeclineSchema.parse(input);
  if (row.status === 'declined' && row.response_request_id === value.requestId)
    return publicView(row);
  const updated = await database()
    .prepare(
      `UPDATE event_invitations SET status='declined',revision=revision+1,response_request_id=?,responded_at=now()
       WHERE id=? AND event_id=? AND status='pending' AND expires_at>now() RETURNING *`,
    )
    .bind(value.requestId, row.id, row.event_id)
    .first();
  if (!updated) throw unavailable();
  return publicView(invitationRowSchema.parse(updated));
}
