import { z } from 'zod';

export const publicSeriesEventSchema = z.object({
  slug: z.string(),
  urlSlug: z.string(),
  title: z.string(),
  description: z.string(),
  venue: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  revision: z.number().int(),
  updatedAt: z.string(),
  current: z.boolean(),
});
export const publicEventSeriesSchema = z.object({
  events: z.array(publicSeriesEventSchema).max(25),
});
export type PublicEventSeries = z.infer<typeof publicEventSeriesSchema>;
