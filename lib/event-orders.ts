import { z } from 'zod';
import { answersSchema } from './registration-answers.ts';
import { postLinkTokenSchema } from './social-post-links.ts';
import type { SavedAnswer } from './registration-answers';
import type { RegistrationQuestion } from './event-ticketing';
import type { OrderPayment } from './event-money';
import { refundRequestInputSchema } from './event-money';
import type { OrderPrice } from './event-discounts';

export const attendeeInputSchema = z.object({
  name: z.string().trim().min(1).max(150),
  email: z
    .union([z.email().max(254), z.literal('')])
    .transform((v) => v.toLowerCase()),
  answers: answersSchema,
});
export const orderInputSchema = z
  .object({
    requestId: z.uuid(),
    manageToken: z.string().regex(/^[a-f0-9]{64}$/),
    name: z.string().trim().min(1).max(150),
    email: z
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    website: z.literal('').default(''),
    quoteId: z.uuid().optional(),
    discountCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{0,40}$/)
      .optional(),
    acceptedTotal: z.number().int().min(0).max(999999999).optional(),
    acceptedCurrency: z.string().max(3).optional(),
    accessCode: z.string().trim().max(80).default(''),
    trackingSource: z
      .string()
      .regex(/^[a-zA-Z0-9._-]{0,80}$/)
      .default(''),
    via: postLinkTokenSchema,
    items: z
      .array(
        z.object({
          ticketId: z.uuid().nullable(),
          quantity: z.number().int().min(1).max(10),
          answers: answersSchema,
          attendees: z.array(attendeeInputSchema).max(10),
        }),
      )
      .min(1)
      .max(10),
  })
  .superRefine((v, ctx) => {
    if (new Set(v.items.map((i) => i.ticketId)).size !== v.items.length)
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'Choose each ticket type once.',
      });
    if (v.items.reduce((sum, i) => sum + i.quantity, 0) > 10)
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'Reserve up to 10 tickets per order.',
      });
    v.items.forEach((item, index) => {
      if (item.attendees.length && item.attendees.length !== item.quantity)
        ctx.addIssue({
          code: 'custom',
          path: ['items', index, 'attendees'],
          message: 'Add details for every ticket.',
        });
    });
  });
export type OrderInput = z.infer<typeof orderInputSchema>;
export type Admission = {
  id: string;
  name: string;
  email: string;
  answers: SavedAnswer[];
  checkedInAt: string | null;
};
export type OrderItem = {
  id: string;
  revision: number;
  ticketId: string | null;
  ticketName: string;
  status: 'going' | 'waitlist' | 'cancelled';
  quantity: number;
  admissions: Admission[];
  answers: SavedAnswer[];
};
export type OrderReceipt = {
  id: string;
  revision: number;
  name: string;
  email: string;
  status: 'going' | 'waitlist' | 'cancelled' | 'mixed' | 'pending';
  payment?: OrderPayment;
  pricing?: OrderPrice;
  items: OrderItem[];
  questions: RegistrationQuestion[];
  collectAttendees: boolean;
  allowEdits: boolean;
  canCancel: boolean;
  confirmationMessage: string;
  onlineUrl: string;
  createdAt: string;
};
export const orderManageSchema = z.object({
  manageToken: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.number().int().min(1).optional(),
  action: z
    .enum(['read', 'cancel', 'update', 'refresh', 'request_refund'])
    .default('read'),
  refund: refundRequestInputSchema.optional(),
  items: z
    .array(
      z.object({
        id: z.uuid(),
        answers: answersSchema,
        attendees: z
          .array(attendeeInputSchema.extend({ id: z.uuid() }))
          .min(1)
          .max(10),
      }),
    )
    .min(1)
    .max(10)
    .optional(),
});
