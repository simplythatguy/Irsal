import { z } from 'zod';
import type { CommunicationState } from './event-communications';

export const messageAudienceSchema = z.enum([
  'going',
  'checked_in',
  'not_checked_in',
  'waitlist',
  'invited',
]);
export type MessageAudience = z.infer<typeof messageAudienceSchema>;
export const messageAudiences = messageAudienceSchema.options;

const sendAtSchema = z.iso.datetime().nullable().default(null);
export const messageReviewSchema = z
  .object({
    requestId: z.uuid(),
    audience: messageAudienceSchema,
    message: z.string().trim().min(1).max(3000),
    sendAt: sendAtSchema,
  })
  .strict();
export const invitationPersonSchema = z
  .object({
    email: z
      .string()
      .trim()
      .max(254)
      .pipe(z.email())
      .transform((value) => value.toLowerCase()),
    name: z
      .string()
      .trim()
      .max(150)
      .transform((value) => value.replace(/[\r\n]+/g, ' '))
      .default(''),
  })
  .strict();
export const invitationReviewSchema = z
  .object({
    requestId: z.uuid(),
    people: z.array(invitationPersonSchema).min(1).max(500),
    note: z.string().trim().max(1000).default(''),
    sendAt: sendAtSchema,
  })
  .strict();
export const batchDecisionSchema = z
  .object({
    revision: z.number().int().min(1),
    confirmed: z.literal(true),
  })
  .strict();

export const invitationTokenSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const publicInvitationReadSchema = z
  .object({ token: invitationTokenSchema })
  .strict();
export const publicInvitationAcceptSchema = z
  .object({
    token: invitationTokenSchema,
    requestId: z.uuid(),
    manageToken: z.string().regex(/^[a-f0-9]{64}$/),
    name: z.string().trim().max(150).optional(),
    ticketId: z.uuid().optional(),
    answers: z.unknown().optional(),
  })
  .strict();
export const publicInvitationDeclineSchema = z
  .object({ token: invitationTokenSchema, requestId: z.uuid() })
  .strict();

export type MessageBatchKind = 'message' | 'invitation';
export type MessageBatchState = 'review' | 'confirmed' | 'cancelled';
export type MessageExclusionReason =
  | 'no_email'
  | 'duplicate_email'
  | 'already_registered'
  | 'already_invited'
  | 'declined';
export type MessageRecipient = {
  id: string;
  type: 'guest' | 'invitation';
  recipientId: string;
  recipientRevision: number;
  name: string;
  email: string;
  state: CommunicationState;
  attention: string;
  acceptedAt: string | null;
  deliveredAt: string | null;
};
export type MessageExclusion = {
  type: 'guest' | 'invitation' | 'person';
  id: string | null;
  name: string;
  email: string;
  reason: MessageExclusionReason;
};
/**
 * `sent` counts provider acceptance (it includes delivered and later problems).
 * `delivered` counts only saved provider delivery reports. Nothing reports reads.
 */
export type MessageCounts = {
  recipients: number;
  waiting: number;
  sent: number;
  delivered: number;
  failed: number;
  unknown: number;
  cancelled: number;
};
export type MessageBatchSummary = {
  id: string;
  kind: MessageBatchKind;
  revision: number;
  state: MessageBatchState;
  audience: MessageAudience | null;
  subject: string;
  message: string;
  pageRevision: number;
  recipientCount: number;
  counts: MessageCounts;
  sendAt: string;
  createdAt: string;
  expiresAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
};
export type MessageBatch = MessageBatchSummary & {
  preview: string;
  recipients: MessageRecipient[];
  excluded: MessageExclusion[];
};
export type EmailConfigurationDiagnostic = {
  provider: string;
  configured: boolean;
  sending: string;
  deliveryVerified: boolean;
};
export type MessageOverview = {
  configuration: EmailConfigurationDiagnostic;
  audiences: Record<MessageAudience, { guests: number; reachable: number }>;
  items: MessageBatchSummary[];
};

export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'expired';
export type InvitedPerson = {
  id: string;
  email: string;
  name: string;
  status: InvitationStatus;
  invitedAt: string;
  respondedAt: string | null;
  delivery: CommunicationState | null;
};
export type InvitationCandidate = {
  email: string;
  name: string;
  source: 'past_guest' | 'contact';
};
export type InvitationOverview = {
  configuration: EmailConfigurationDiagnostic;
  invited: InvitedPerson[];
  candidates: InvitationCandidate[];
  items: MessageBatchSummary[];
};
