import { z } from 'zod';
import {
  MAX_PIN_DISTANCE_METRES,
  pinAddressSchema,
  pinDistanceMetres,
} from './event-workspace.ts';

const pointSchema = pinAddressSchema.pick({ lat: true, lng: true });

export const eventLocationSchema = pointSchema
  .extend({ address: pinAddressSchema })
  .refine(
    (location) =>
      pinDistanceMetres(location.address, location) <= MAX_PIN_DISTANCE_METRES,
    {
      path: ['lat'],
      message:
        'Choose a precise pin within 5 km of the address, or select a closer address.',
    },
  );
export type EventLocation = z.infer<typeof eventLocationSchema>;

export const publicEventLocationSchema = pointSchema.extend({
  address: z.string().trim().min(1).max(500),
});
export type PublicEventLocation = z.infer<typeof publicEventLocationSchema>;

/** A text-only venue change cannot publish the previous venue's precise pin. */
export function publicEventLocation(
  location: EventLocation | null | undefined,
  venue: string,
): PublicEventLocation | undefined {
  const parsed = eventLocationSchema.safeParse(location);
  // The pin belongs to the venue it was chosen for: its place name, or for older pins its address.
  const anchors = [parsed.data?.address.name, parsed.data?.address.label]
    .filter((anchor): anchor is string => !!anchor)
    .map((anchor) => anchor.slice(0, 300).trim());
  if (!parsed.success || !anchors.includes(venue.trim())) return undefined;
  return {
    address: parsed.data.address.label,
    lat: parsed.data.lat,
    lng: parsed.data.lng,
  };
}

export function eventLocationUrl(point: { lat: number; lng: number }): string {
  const { lat, lng } = pointSchema.parse(point);
  return (
    'https://www.google.com/maps/search/?api=1&query=' +
    encodeURIComponent(`${lat},${lng}`)
  );
}
