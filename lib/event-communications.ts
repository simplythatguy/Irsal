import { z } from 'zod';
import { eventDateLine } from './event-page-state.ts';

export const communicationSourceSchema = z.enum(['rsvp', 'order']);
export type CommunicationSource = z.infer<typeof communicationSourceSchema>;
export const communicationPurposeSchema = z.enum([
  'confirmation',
  'reminder',
  'event_update',
  'cancellation',
]);
export type CommunicationPurpose = z.infer<typeof communicationPurposeSchema>;
export const communicationReviewSchema = z
  .object({
    requestId: z.uuid(),
    source: communicationSourceSchema,
    sourceId: z.uuid(),
    sourceRevision: z.number().int().min(1),
    purpose: communicationPurposeSchema,
    message: z.string().trim().max(3000).default(''),
    sendAt: z.iso.datetime().nullable().default(null),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      ['event_update', 'cancellation'].includes(value.purpose) &&
      !value.message
    )
      ctx.addIssue({
        code: 'custom',
        path: ['message'],
        message: 'Add the attendee update to review.',
      });
  });
export const communicationSubmitSchema = z
  .object({
    reviewId: z.uuid(),
    revision: z.number().int().min(1),
    confirmed: z.literal(true),
  })
  .strict();
export const communicationCancelSchema = z.object({ revision: z.number().int().positive(), confirmed: z.literal(true) }).strict();
export const communicationRecoverySchema = z
  .object({
    email: z
      .string()
      .trim()
      .max(254)
      .pipe(z.email())
      .transform((value) => value.toLowerCase()),
    requestId: z.uuid(),
  })
  .strict();
export const communicationStateSchema = z.enum([
  'review',
  'queued',
  'submitting',
  'unknown',
  'accepted',
  'delivered',
  'bounced',
  'complained',
  'failed',
  'cancelled',
]);
export type CommunicationState = z.infer<typeof communicationStateSchema>;
export type CommunicationReceipt = {
  id: string;
  revision: number;
  source: CommunicationSource;
  sourceId: string;
  sourceRevision: number;
  pageRevision: number;
  purpose: CommunicationPurpose;
  recipient: string;
  subject: string;
  preview: string;
  state: CommunicationState;
  createdAt: string;
  acceptedAt: string | null;
  deliveredAt: string | null;
  attention: string;
  sendAt: string;
};
export type CommunicationSnapshot = {
  title: string;
  date: string;
  time: string;
  venue: string;
  startsAt?: string | null;
  endsAt?: string | null;
  timeZone?: string | null;
};
/** The schedule fields an email reads from a published snapshot, when it has them. */
export const emailScheduleShape = {
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
  timeZone: z.string().nullable().optional(),
};
/**
 * "Saturday 14 November · 8:00 PM · Skyline Terrace": the event's date line as every Irsal surface
 * writes it (never "Today" in mail read later), then the place.
 */
export function emailWhenLine(snapshot: Omit<CommunicationSnapshot, 'title'>) {
  const schedule = { startsAt: snapshot.startsAt ?? null, endsAt: snapshot.endsAt ?? null, timeZone: snapshot.timeZone ?? null };
  return [eventDateLine(schedule, snapshot, { relative: false }), snapshot.venue].filter(Boolean).join(' · ');
}
/**
 * A receipt email's parts, in the order the plain-text email prints them. `text` is that email;
 * the parts let a preview show it as an email, with its links as buttons.
 */
export function communicationParts(input: {
  purpose: CommunicationPurpose;
  snapshot: CommunicationSnapshot;
  publicUrl: string;
  privateUrl: string;
  message?: string;
}) {
  const { purpose, snapshot } = input;
  const title =
    snapshot.title
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 150) || 'Your event';
  const subjects: Record<CommunicationPurpose, string> = {
    confirmation: 'Your registration: ',
    reminder: 'Event reminder: ',
    event_update: 'Event update: ',
    cancellation: 'Event cancellation notice: ',
  };
  const introductions: Record<CommunicationPurpose, string> = {
    confirmation:
      'Your registration was saved. Check your private confirmation for your current ticket or waitlist status.',
    reminder:
      'A reminder from your event organizer. Check your private confirmation for your current ticket or waitlist status.',
    event_update: 'Your event organizer has shared an update.',
    cancellation:
      'Your event organizer has shared a cancellation notice. Check your confirmation for the status of your registration. This email does not issue a refund.',
  };
  const parts = {
    subject: subjects[purpose] + title,
    title,
    introduction: introductions[purpose],
    message: input.message ?? '',
    when: emailWhenLine(snapshot),
    publicUrl: input.publicUrl,
    privateUrl: input.privateUrl,
    caution: 'Keep your private confirmation link to yourself. It allows changes to your registration.',
  };
  const text = [
    parts.title,
    parts.introduction,
    parts.message,
    parts.when,
    'Event page: ' + parts.publicUrl,
    'Private confirmation: ' + parts.privateUrl,
    parts.caution,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { ...parts, text };
}

export function communicationText(input: Parameters<typeof communicationParts>[0]) {
  const { subject, text } = communicationParts(input);
  return { subject, text };
}
