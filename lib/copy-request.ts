import { z } from 'zod';
import { eventSchema, eventTextUpdateSchema } from './validation.ts';
import { CAPTION_CHANNELS } from './copy-guidance.ts';

const corrections = z.array(z.string().max(1200)).max(12).optional();
const eventInput = {
  event: eventSchema,
  eventUpdates: z.array(eventTextUpdateSchema).max(60).optional(),
  brandBrief: z.string().max(3000).optional(),
};
const copyRequestSchema = z.discriminatedUnion('purpose', [
  z.object({
    purpose: z.literal('poster'),
    brief: z.string().max(10000),
    requiredCorrections: corrections,
  }),
  z.object({
    purpose: z.literal('edit'),
    brief: z.string().max(10000),
    ...eventInput,
    text: z
      .array(
        z.object({
          id: z.string().max(80),
          role: z.string().max(30),
          text: z.string().max(2500).optional(),
          locked: z.boolean().optional(),
        }),
      )
      .max(60),
    requiredCorrections: corrections,
  }),
  z.object({
    purpose: z.literal('caption'),
    ...eventInput,
    platform: z.enum(CAPTION_CHANNELS.map((channel) => channel.value)),
    format: z.enum(['post', 'reel']).optional(),
    postType: z.enum(['post', 'carousel', 'message']).optional(),
    tone: z.string().max(80),
    instruction: z.string().max(2500).optional(),
    current: z.string().max(5000).optional(),
    currentContext: z
      .array(
        z.object({
          id: z.string().max(40),
          phrase: z.string().max(180),
        }),
      )
      .max(3)
      .optional(),
    requiredCorrections: corrections,
  }),
]);

export type CopyRequest = z.infer<typeof copyRequestSchema>;

/** This boundary deliberately cannot carry a poster, image, style or conversation history. */
export function prepareCopyRequest(input: CopyRequest) {
  // Parse at runtime as well: callers passing a whole object cannot smuggle its
  // visual fields through TypeScript's structural type compatibility.
  const { purpose, ...words } = copyRequestSchema.parse(input);
  const compact = Object.fromEntries(
    Object.entries(words).filter(
      ([, value]) =>
        value !== undefined &&
        value !== '' &&
        (!Array.isArray(value) || value.length),
    ),
  );
  return {
    input: compact,
    purpose,
    // Includes thinking and JSON. A ceiling, not a target; never auto-escalated.
    maxOutputTokens: purpose === 'caption' ? 2048 : 4096,
  };
}
