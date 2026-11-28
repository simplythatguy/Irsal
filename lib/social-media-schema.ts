import { z } from 'zod';

export const socialMediaSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(200),
  kind: z.enum(['image', 'video']),
  contentType: z.enum(['image/jpeg', 'video/mp4']),
  bytes: z.number().int().positive().max(50_000_000),
  width: z.number().int().min(1).max(16384),
  height: z.number().int().min(1).max(16384),
  duration: z
    .number()
    .positive()
    .max(4 * 60 * 60)
    .optional(),
  canvasId: z.string().max(100).optional(),
  sourceFingerprint: z.string().max(80).optional(),
  presentation: z.enum(['feed', 'story']).optional(),
});
export type SocialMedia = z.infer<typeof socialMediaSchema>;
