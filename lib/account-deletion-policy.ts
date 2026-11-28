import { z } from 'zod';

export const exitReasons = [
  { value: 'no-longer-needed', label: 'I no longer need Irsal' },
  { value: 'design-results', label: 'The designs did not meet my needs' },
  { value: 'difficult-to-use', label: 'It was difficult to use' },
  { value: 'technical-problems', label: 'I had technical problems' },
  { value: 'other', label: 'Other' },
] as const;
export const accountDeletionSchema = z
  .object({
    confirmation: z.literal('DELETE'),
    reasons: z
      .array(z.enum(exitReasons.map((reason) => reason.value)))
      .max(exitReasons.length),
    other: z.string().trim().max(1000).default(''),
  })
  .strict()
  .transform((input) => ({
    ...input,
    reasons: [...new Set(input.reasons)],
    other: input.reasons.includes('other') ? input.other : '',
  }));
