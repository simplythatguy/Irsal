import { z } from 'zod';
export const answerValueSchema = z.union([
  z.string().max(2000),
  z.array(z.string().max(150)).max(20),
  z.boolean(),
]);
export const answersSchema = z
  .record(z.uuid(), answerValueSchema)
  .refine((v) => Object.keys(v).length <= 20, 'Too many answers.');
export type RegistrationAnswers = z.infer<typeof answersSchema>;
export type SavedAnswer = {
  id: string;
  label: string;
  value: string | string[] | boolean;
};
