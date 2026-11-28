import { z } from 'zod';
const text = (maximum: number) => z.string().trim().min(1).max(maximum);
const id = z.uuid();
const resourceSchema = z
  .object({
    id,
    title: text(120),
    body: z.string().trim().max(2000).default(''),
    url: z
      .union([
        z.literal(''),
        z
          .url()
          .max(2000)
          .refine((raw) => {
            const url = new URL(raw);
            return url.protocol === 'https:' && !url.username && !url.password;
          }, 'Use an HTTPS link without credentials.'),
      ])
      .default(''),
  })
  .strict();
const pollBase = { id, question: text(240), open: z.boolean() };
const choicePollSchema = z
  .object({
    ...pollBase,
    kind: z.literal('choice'),
    options: z
      .array(z.object({ id, label: text(120) }).strict())
      .min(2)
      .max(8),
    showResults: z.boolean(),
  })
  .strict();
const textPollSchema = z
  .object({ ...pollBase, kind: z.literal('text') })
  .strict();
export const engagementPollSchema = z.discriminatedUnion('kind', [
  choicePollSchema,
  textPollSchema,
]);
export const engagementDraftSchema = z
  .object({
    enabled: z.boolean().default(false),
    expiresAt: z.iso.datetime().nullable().default(null),
    resources: z.array(resourceSchema).max(12).default([]),
    polls: z.array(engagementPollSchema).max(8).default([]),
    qaEnabled: z.boolean().default(false),
  })
  .strict()
  .superRefine((value, context) => {
    const ids = [
      ...value.resources.map((row) => row.id),
      ...value.polls.map((row) => row.id),
      ...value.polls.flatMap((poll) =>
        poll.kind === 'choice' ? poll.options.map((option) => option.id) : [],
      ),
    ];
    if (new Set(ids).size !== ids.length)
      context.addIssue({
        code: 'custom',
        message: 'Use a different identity for each resource, poll and option.',
      });
  });
export type EngagementDraft = z.infer<typeof engagementDraftSchema>;
export type EngagementPoll = z.infer<typeof engagementPollSchema>;
export const engagementCapabilitySchema = z
  .object({
    kind: z.enum(['order', 'rsvp']),
    manageToken: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type EngagementCapability = z.infer<typeof engagementCapabilitySchema>;
export const engagementHostWriteSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.enum(['save', 'publish']),
      requestId: id,
      revision: z.number().int().min(0),
      draft: engagementDraftSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal('moderate'),
      requestId: id,
      questionId: id,
      revision: z.number().int().min(1),
      decision: z.enum(['approve', 'reject']),
      publicQuestion: z.string().trim().max(1000),
      answer: z.string().trim().max(2000),
    })
    .strict()
    .superRefine((value, context) => {
      if (
        value.decision === 'approve' &&
        (!value.publicQuestion || !value.answer)
      )
        context.addIssue({
          code: 'custom',
          message:
            'Review the public question and add an answer before publishing.',
        });
      if (value.decision === 'reject' && (value.publicQuestion || value.answer))
        context.addIssue({
          code: 'custom',
          message: 'Rejected questions cannot contain public wording.',
        });
    }),
]);
export type EngagementHostWrite = z.infer<typeof engagementHostWriteSchema>;
const capabilityFields = engagementCapabilitySchema.shape;
export const engagementPublicInputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read'), ...capabilityFields }).strict(),
  z
    .object({
      action: z.literal('respond'),
      ...capabilityFields,
      requestId: id,
      round: z.number().int().min(1),
      pollId: id,
      answer: text(1000),
    })
    .strict(),
  z
    .object({
      action: z.literal('question'),
      ...capabilityFields,
      requestId: id,
      round: z.number().int().min(1),
      question: text(1000),
    })
    .strict(),
]);
export type EngagementPublicInput = z.infer<typeof engagementPublicInputSchema>;
export const engagementQuestionSchema = z.object({
  id,
  revision: z.number().int(),
  round: z.number().int(),
  question: z.string(),
  status: z.enum(['pending', 'approved', 'rejected']),
  publicQuestion: z.string(),
  answer: z.string(),
});
export type EngagementQuestion = z.infer<typeof engagementQuestionSchema>;
export type EngagementRecord = {
  eventId: string;
  revision: number;
  publishedRevision: number;
  draft: EngagementDraft;
  published: EngagementDraft | null;
  rounds: { round: number; publishedAt: string; snapshot: EngagementDraft }[];
  selectedRound: number;
  questions: EngagementQuestion[];
  responses: { id: string; pollId: string; answer: string; round: number }[];
  responseCount: number;
  responsePage: number;
  responsePages: number;
};
const responseFields = {
  response: z.string().nullable(),
  results: z
    .array(z.object({ optionId: id, count: z.number().int().min(0) }))
    .nullable(),
};
export const attendeeHubSchema = z.object({
  available: z.boolean(),
  round: z.number().int(),
  expiresAt: z.string().nullable(),
  resources: z.array(resourceSchema),
  polls: z.array(
    z.discriminatedUnion('kind', [
      choicePollSchema.extend(responseFields),
      textPollSchema.extend(responseFields),
    ]),
  ),
  qaEnabled: z.boolean(),
  questions: z.array(
    z.object({ id, question: z.string(), answer: z.string() }),
  ),
  ownQuestions: z.array(engagementQuestionSchema),
});
export type AttendeeHubData = z.infer<typeof attendeeHubSchema>;
