import { z } from 'zod';

export const webSourceUrlSchema = z.string().min(1).max(500).refine((value) => {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !/\p{Cc}/u.test(value);
  } catch {
    return false;
  }
}, 'Use a source link with an http or https address.');

export const webSearchResultSchema = z.object({
  text: z.string().trim().min(1).max(6000),
  sources: z.array(z.object({
    title: z.string().min(1).max(120),
    url: webSourceUrlSchema,
  }).strict()).min(1).max(6),
  checkedAt: z.iso.datetime({ offset: true }),
}).strict();
export type StudioWebSearchResult = z.infer<typeof webSearchResultSchema>;

export const humanContactSchema = z.discriminatedUnion('available', [
  z.object({
    available: z.literal(true),
    name: z.string().trim().min(1).max(80),
    phone: z.string().regex(/^\+[1-9]\d{7,14}$/),
  }).strict(),
  z.object({
    available: z.literal(false),
    reason: z.string().min(1).max(300),
  }).strict(),
]);
export type StudioHumanContact = z.infer<typeof humanContactSchema>;

export const studioWebSearchInputSchema = z.object({
  eventId: z.uuid(),
  revision: z.number().int().positive(),
  userMessageId: z.string().min(1).max(80),
  query: z.string().trim().min(1).max(1000),
}).strict();
