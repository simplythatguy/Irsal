import { z } from 'zod';
import type { SocialAccount } from './social-contract';
export const audienceKinds = [
  'contacts',
  'broadcasts',
  'sequences',
  'comment-automations',
  'workflows',
] as const;
export type AudienceKind = (typeof audienceKinds)[number];
export type AudienceItem = {
  id: string;
  name: string;
  status: string;
  preview: string;
  tags: string[];
  email: string;
  company: string;
  notes: string;
  subscribed: boolean;
  blocked: boolean;
  counts: Record<string, number>;
  scheduledAt: string | null;
  updatedAt: string | null;
};
export type AudienceList = {
  accounts: SocialAccount[];
  accountId: string | null;
  items: AudienceItem[];
  nextSkip: number | null;
};
export type AudienceDetail = {
  item: AudienceItem;
  reviewHash: string;
  message: string;
  steps: { delayMinutes: number; text: string }[];
  recipients: { id: string; name: string; status: string; error: string }[];
  logs: { id: string; status: string; at: string; error: string }[];
  nextSkip: number | null;
};
const template = z
  .object({
    name: z.string().min(1).max(512),
    language: z.string().min(1).max(30),
  })
  .strict();
export const audienceCreateSchema = z
  .object({
    requestId: z.uuid(),
    accountId: z.string().min(1).max(100),
    kind: z.enum(audienceKinds),
    name: z.string().trim().min(1).max(150),
    email: z.email().or(z.literal('')).optional(),
    company: z.string().max(200).optional(),
    notes: z.string().max(4000).optional(),
    tags: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    subscribed: z.boolean().optional(),
    identifier: z.string().max(200).optional(),
    message: z.string().max(4000).optional(),
    template: template.optional(),
    steps: z
      .array(
        z
          .object({
            delayMinutes: z.number().int().min(0).max(43200),
            message: z.string().max(4000).optional(),
            template: template.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(8)
      .optional(),
    keywords: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    confirmed: z.boolean().optional(),
  })
  .strict();
export const audienceActionSchema = z
  .object({
    requestId: z.uuid(),
    accountId: z.string().min(1).max(100),
    kind: z.enum(audienceKinds),
    id: z.string().min(1).max(150),
    action: z.enum([
      'update',
      'send',
      'schedule',
      'cancel',
      'activate',
      'pause',
      'enroll',
      'recipients',
      'delete',
    ]),
    reviewHash: z.string().max(100),
    confirmed: z.literal(true),
    scheduledAt: z.iso.datetime({ offset: true }).optional(),
    contactIds: z.array(z.string().min(1).max(150)).min(1).max(200).optional(),
    changes: z
      .object({
        name: z.string().trim().min(1).max(150).optional(),
        tags: z.array(z.string().max(60)).max(30).optional(),
        notes: z.string().max(4000).optional(),
        subscribed: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
