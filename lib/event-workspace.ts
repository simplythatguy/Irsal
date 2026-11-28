import { z } from 'zod';
import { brandKitSchema } from './campaign-brand.ts';
import type { Campaign, CampaignGroup } from './document.ts';
import { normalizeZonedStart } from './event-dates.ts';

const id = z.string().min(1).max(80);
const revision = z.number().int().min(1);
const uniqueIds = z
  .array(z.string().min(1).max(300))
  .max(50)
  .refine(
    (values) => new Set(values).size === values.length,
    'Choose each connected account only once.',
  );

/** UTC instants may use any display zone; a local offset keeps its clock time in that zone. */
export const eventLifecycleSchema = z
  .object({
    startsAt: z.iso.datetime({ offset: true }).nullable().optional(),
    endsAt: z.iso.datetime({ offset: true }).optional(),
    timeZone: z.string().min(1).max(100).optional(),
    settlement: z.enum(['auto', 'active', 'settled']),
  })
  .superRefine((value, context) => {
    if (
      value.startsAt &&
      value.endsAt &&
      Date.parse(value.startsAt) >= Date.parse(value.endsAt)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['startsAt'],
        message: 'Set an end after the event start.',
      });
    }
    if ((value.startsAt || value.endsAt) && !value.timeZone) {
      context.addIssue({
        code: 'custom',
        path: ['endsAt'],
        message: 'Provide an exact datetime and its time zone together.',
      });
      return;
    }
    if (!value.timeZone) return;
    try {
      if (/^[+-]/.test(value.timeZone))
        throw new Error('Use a named time zone.');
      new Intl.DateTimeFormat('en', { timeZone: value.timeZone });
    } catch {
      context.addIssue({
        code: 'custom',
        path: ['timeZone'],
        message: 'Use a valid named time zone.',
      });
      return;
    }
    for (const field of ['startsAt', 'endsAt'] as const) {
      const instant = value[field];
      if (!instant) continue;
      try {
        if (normalizeZonedStart(instant, value.timeZone) === null)
          throw new Error('This time does not exist in its time zone because the clocks change.');
      } catch (cause) {
        context.addIssue({
          code: 'custom',
          path: [field],
          message: cause instanceof Error ? cause.message : 'Choose a valid time.',
        });
      }
    }
  })
  // A stated clock time is the organizer's; this runtime's zone rules supply its offset.
  .transform((value) =>
    value.timeZone
      ? {
          ...value,
          ...(value.startsAt
            ? { startsAt: normalizeZonedStart(value.startsAt, value.timeZone) ?? value.startsAt }
            : {}),
          ...(value.endsAt
            ? { endsAt: normalizeZonedStart(value.endsAt, value.timeZone) ?? value.endsAt }
            : {}),
        }
      : value,
  );
export type EventLifecycle = z.infer<typeof eventLifecycleSchema>;

export const carouselGroupSchema = z.object({
  id,
  name: z.string().trim().min(1).max(100),
  canvasIds: z
    .array(id)
    .min(2)
    .max(12)
    .refine(
      (values) => new Set(values).size === values.length,
      'A carousel cannot repeat a poster.',
    ),
});
export type CarouselGroup = z.infer<typeof carouselGroupSchema>;
export const eventOrganizationOverridesSchema = z.object({
  brandBrief: z.string().max(3000).optional(),
  brandKit: brandKitSchema.optional(),
  connectedAccountIds: uniqueIds.optional(),
});
export type EventOrganizationOverrides = z.infer<
  typeof eventOrganizationOverridesSchema
>;

export const teamInputSchema = z.object({
  organizationId: z.uuid(),
  name: z.string().trim().min(1).max(150),
});
export const teamUpdateSchema = teamInputSchema
  .pick({ name: true })
  .extend({ revision });
export const revisionInputSchema = z.object({ revision });
export type Team = z.infer<typeof teamInputSchema> & {
  id: string;
  revision: number;
  updatedAt: string;
};

/** A sidebar team choice is valid only inside its owned organization. */
export function eventTeamId(
  teams: readonly Pick<Team, 'id' | 'organizationId'>[] | undefined,
  organizationId: string | null | undefined,
  teamId: string | null | undefined,
): string | null {
  return teamId &&
    teams?.some(
      (team) => team.id === teamId && team.organizationId === organizationId,
    )
    ? teamId
    : null;
}

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
export const pinAddressSchema = z.object({
  label: z.string().trim().min(1).max(500),
  lat: latitude,
  lng: longitude,
  placeId: z.string().trim().min(1).max(300).optional(),
  /** The place's name when the organizer chose it ("Burj Khalifa"); the label is its address. */
  name: z.string().trim().min(1).max(300).optional(),
});
export const MAX_PIN_DISTANCE_METRES = 5000;
/** Great-circle distance, including points crossing the antimeridian. */
export function pinDistanceMetres(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
) {
  const radians = Math.PI / 180;
  const haversine =
    Math.sin(((b.lat - a.lat) * radians) / 2) ** 2 +
    Math.cos(a.lat * radians) *
      Math.cos(b.lat * radians) *
      Math.sin(((b.lng - a.lng) * radians) / 2) ** 2;
  return (
    2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, haversine))))
  );
}
export const savedPinInputSchema = z
  .object({
    organizationId: z.uuid(),
    teamId: z.uuid().nullable().optional(),
    label: z.string().trim().min(1).max(150),
    address: pinAddressSchema,
    lat: latitude,
    lng: longitude,
  })
  .refine(
    (pin) => pinDistanceMetres(pin.address, pin) <= MAX_PIN_DISTANCE_METRES,
    {
      path: ['lat'],
      message:
        'Choose a precise pin within 5 km of the address, or select a closer address.',
    },
  );
export const savedPinUpdateSchema = savedPinInputSchema.safeExtend({
  revision,
});
export type SavedPin = Omit<z.infer<typeof savedPinInputSchema>, 'teamId'> & {
  id: string;
  ownerId: string;
  teamId: string | null;
  revision: number;
  updatedAt: string;
};
export const organizationDefaultsInputSchema = z.object({
  organizationId: z.uuid(),
  connectedAccountIds: uniqueIds,
  revision: z.number().int().min(0),
});
export type OrganizationDefaults = z.infer<
  typeof organizationDefaultsInputSchema
> & { updatedAt: string };

/** Free-text event dates and archived state never imply settlement. */
export function eventIsSettled(
  event: { lifecycle?: EventLifecycle | null; settled?: boolean | number },
  now: number | Date = Date.now(),
): boolean {
  if (!event.lifecycle) return !!event.settled;
  const parsed = eventLifecycleSchema.safeParse(event.lifecycle);
  if (!parsed.success) return false;
  if (parsed.data.settlement !== 'auto')
    return parsed.data.settlement === 'settled';
  return !!parsed.data.endsAt && Date.parse(parsed.data.endsAt) <= Number(now);
}

/** Resolve saved choices only. This neither starts generation nor selects accounts for publication. */
export function eventOrganizationDefaults(
  event: Pick<Campaign, 'organizationOverrides'>,
  organization: Pick<CampaignGroup, 'brandBrief' | 'brandKit'>,
  defaults?: Pick<OrganizationDefaults, 'connectedAccountIds'>,
) {
  return {
    brandBrief:
      event.organizationOverrides?.brandBrief ?? organization.brandBrief,
    brandKit: event.organizationOverrides?.brandKit ?? organization.brandKit,
    connectedAccountIds:
      event.organizationOverrides?.connectedAccountIds ??
      defaults?.connectedAccountIds ??
      [],
  };
}
