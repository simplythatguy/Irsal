import { z } from 'zod';
import { ticketCurrencySchema } from './event-money';
const instant = z.iso.datetime({ offset: true }).nullable();
const reductionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('fixed'),
    amount: z.number().int().min(1).max(99999999),
  }),
  z.object({
    kind: z.literal('percent'),
    basisPoints: z.number().int().min(1).max(10000),
  }),
]);
const common = {
  id: z.uuid(),
  name: z.string().trim().min(1).max(100),
  enabled: z.boolean(),
  reduction: reductionSchema,
  ticketIds: z.array(z.uuid()).max(20),
  opensAt: instant,
  closesAt: instant,
  maxUses: z.number().int().min(1).max(1000000).nullable(),
};
export const discountOfferSchema = z
  .discriminatedUnion('kind', [
    z.object({
      ...common,
      kind: z.literal('code'),
      code: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9_-]{2,40}$/),
    }),
    z.object({
      ...common,
      kind: z.literal('quantity'),
      minimumQuantity: z.number().int().min(2).max(10),
    }),
  ])
  .superRefine((v, ctx) => {
    if (
      v.opensAt &&
      v.closesAt &&
      Date.parse(v.opensAt) >= Date.parse(v.closesAt)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['closesAt'],
        message: 'End time must follow the start time.',
      });
    if (new Set(v.ticketIds).size !== v.ticketIds.length)
      ctx.addIssue({
        code: 'custom',
        path: ['ticketIds'],
        message: 'Choose each ticket once.',
      });
  });
export type DiscountOffer = z.infer<typeof discountOfferSchema>;
export const discountSettingsSchema = z
  .object({
    currency: ticketCurrencySchema,
    offers: z.array(discountOfferSchema).max(50),
  })
  .superRefine((v, ctx) => {
    if (new Set(v.offers.map((o) => o.id)).size !== v.offers.length)
      ctx.addIssue({
        code: 'custom',
        path: ['offers'],
        message: 'Offer IDs must be unique.',
      });
    const codes = v.offers.flatMap((o) => (o.kind === 'code' ? [o.code] : []));
    if (new Set(codes).size !== codes.length)
      ctx.addIssue({
        code: 'custom',
        path: ['offers'],
        message: 'Use each discount code once.',
      });
  });
export const discountWriteSchema = z
  .object({
    revision: z.number().int().min(0),
    settings: discountSettingsSchema,
    confirmed: z.literal(true),
  })
  .strict();
export const quoteInputSchema = z
  .object({
    discountCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{0,40}$/)
      .default(''),
    accessCode: z.string().trim().max(80).default(''),
    items: z
      .array(
        z
          .object({
            ticketId: z.uuid().nullable(),
            quantity: z.number().int().min(1).max(10),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (
      new Set(v.items.map((i) => i.ticketId)).size !== v.items.length ||
      v.items.reduce((n, i) => n + i.quantity, 0) > 10
    )
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'Choose each ticket once, up to ten tickets total.',
      });
  });
const priceFields = {
  subtotal: z.number().int().nonnegative(),
  discount: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  currency: ticketCurrencySchema,
  offerId: z.uuid().nullable(),
  label: z.string(),
  code: z.string(),
};
export const orderPriceSchema = z
  .object(priceFields)
  .refine(
    (p) => p.subtotal === p.discount + p.total,
    'Ticket totals do not balance.',
  );
export const orderQuoteSchema = z
  .object({
    ...priceFields,
    id: z.uuid(),
    ticketingRevision: z.number().int(),
    discountRevision: z.number().int(),
    expiresAt: z.iso.datetime({ offset: true }),
  })
  .refine(
    (p) => p.subtotal === p.discount + p.total,
    'Ticket totals do not balance.',
  );
export type OrderPrice = z.infer<typeof orderPriceSchema>;
export type OrderQuote = z.infer<typeof orderQuoteSchema>;
export type EventDiscountRecord = {
  eventId: string;
  revision: number;
  settings: z.infer<typeof discountSettingsSchema>;
  uses: Record<string, { reserved: number; consumed: number }>;
};
