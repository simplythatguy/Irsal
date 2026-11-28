import { z } from 'zod';

export const EVENT_CATEGORIES = [
  'Community',
  'Arts & culture',
  'Food & drink',
  'Music',
  'Business',
  'Learning',
  'Health & wellbeing',
  'Sports & outdoors',
  'Science & technology',
  'Other',
] as const;
const text = (max: number) => z.string().trim().max(max);
export const organizerProfileSchema = z
  .object({
    name: text(150).min(1),
    bio: text(3000).default(''),
    website: z
      .union([z.url({ protocol: /^https$/ }).max(2000), z.literal('')])
      .default(''),
    city: text(150).default(''),
    published: z.boolean().default(false),
    collections: z
      .array(
        z.object({
          id: z.uuid(),
          name: text(150).min(1),
          description: text(1000),
          eventSlugs: z.array(z.uuid()).max(50),
        }),
      )
      .max(10)
      .default([]),
  })
  .refine(
    (value) =>
      new Set(value.collections.map((c) => c.id)).size ===
      value.collections.length,
    'Each collection needs its own ID.',
  );
export const organizerWriteSchema = z.object({
  revision: z.number().int().min(0),
  profile: organizerProfileSchema,
});
export type OrganizerProfile = z.infer<typeof organizerProfileSchema>;
export type OrganizerRecord = {
  organizationId: string;
  slug: string | null;
  revision: number;
  profile: OrganizerProfile;
  events: { slug: string; title: string }[];
};
export type EventListing = {
  priceFrom?: number | null;
  priceTo?: number | null;
  currency?: string;
  slug: string;
  urlSlug?: string;
  title: string;
  description: string;
  date: string;
  time: string;
  startsAt: string | null;
  endsAt: string | null;
  timeZone: string | null;
  venue: string;
  organizer: string;
  organizerSlug: string | null;
  cover: string | null;
  category: string;
  tags: string[];
  full: boolean;
  open: boolean;
};
export type EventDirectory = {
  events: EventListing[];
  nextPage: number | null;
  nextCursor?: string | null;
};
export type PublicOrganizer = {
  slug: string;
  name: string;
  bio: string;
  city: string;
  website: string;
  collections: {
    id: string;
    name: string;
    description: string;
    eventSlugs: string[];
  }[];
  events: EventListing[];
};
export const discoveryQuerySchema = z
  .object({
    q: text(150).default(''),
    location: text(150).default(''),
    category: text(80).default(''),
    price: z.enum(['all', 'free', 'paid']).default('all'),
    from: z.union([z.iso.date(), z.literal('')]).default(''),
    to: z.union([z.iso.date(), z.literal('')]).default(''),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    after: z.string().max(240).default(''),
    saved: z
      .string()
      .max(3700)
      .regex(/^(?:none|[a-f0-9-]{36}(?:,[a-f0-9-]{36}){0,99})?$/)
      .default(''),
  })
  .refine(
    (v) => !v.from || !v.to || v.from <= v.to,
    'End date must follow the start date.',
  );
