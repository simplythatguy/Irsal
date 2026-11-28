import { z } from 'zod';
import type { PublicEvent } from './event-operations';

const retentionMs = 30 * 60 * 1000;
const prefix = 'irsal-public-registration-selection:v1:';
const selectionSchema = z
  .object({
    savedAt: z.number().int().nonnegative(),
    step: z.enum(['tickets', 'details']),
    items: z
      .array(
        z
          .object({
            ticketId: z.uuid().nullable(),
            quantity: z.number().int().min(1).max(10),
          })
          .strict(),
      )
      .max(10),
  })
  .strict();
export type RegistrationSelection = z.infer<typeof selectionSchema>;
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function registrationStorage(): DraftStorage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

/** The API has no public form revision, so bind to its exact reviewed definition. */
export function registrationDraftKey(event: PublicEvent): string {
  return (
    prefix +
    JSON.stringify({
      event: event.registrationSlug ?? event.slug,
      collectAttendees: event.ticketing?.collectAttendees ?? false,
      currency: event.ticketing?.currency ?? 'cad',
      tickets:
        event.ticketing?.tickets
          .filter((ticket) => !ticket.hidden)
          .map((ticket) => ({
            id: ticket.id,
            name: ticket.name,
            price: ticket.price,
            min: ticket.minPerOrder,
            max: ticket.maxPerOrder,
          })) ?? [],
      questions: event.ticketing?.questions ?? [],
    })
  );
}

export function readRegistrationSelection(
  storage: DraftStorage | null,
  key: string,
  now = Date.now(),
): RegistrationSelection | null {
  try {
    if (!storage) return null;
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = selectionSchema.safeParse(JSON.parse(raw));
    if (
      !parsed.success ||
      now < parsed.data.savedAt ||
      now - parsed.data.savedAt >= retentionMs
    ) {
      storage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function saveRegistrationSelection(
  storage: DraftStorage | null,
  key: string,
  selection: Pick<RegistrationSelection, 'items' | 'step'>,
  now = Date.now(),
): boolean {
  try {
    if (!storage) return false;
    if (!selection.items.length) storage.removeItem(key);
    else
      storage.setItem(
        key,
        JSON.stringify(
          selectionSchema.parse({
            savedAt: now,
            step: selection.step,
            items: selection.items.map(({ ticketId, quantity }) => ({
              ticketId,
              quantity,
            })),
          }),
        ),
      );
    return true;
  } catch {
    return false;
  }
}

export function clearRegistrationSelection(
  storage: DraftStorage | null,
  key: string,
): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Registration remains usable without browser storage.
  }
}
