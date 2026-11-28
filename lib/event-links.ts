import { z } from 'zod';
export const originalEventSlug =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const customEventSlug = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(64)
  .regex(
    /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/,
    'Start with a letter and use letters, numbers and single hyphens.',
  )
  .refine(
    (value) => !originalEventSlug.test(value),
    'Choose a readable event name instead of an ID.',
  );
export const eventLinkWriteSchema = z.object({
  revision: z.number().int().min(1),
  slug: z.union([customEventSlug, z.literal('')]),
});
export function validEventSlug(slug: string) {
  return (
    originalEventSlug.test(slug) ||
    (slug === slug.toLowerCase() && customEventSlug.safeParse(slug).success)
  );
}
