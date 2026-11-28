import { z } from 'zod';

// The OAuth return hash is built by the Share sheet and checked by the
// connect route. Keeping both here stops them drifting apart again.
export function shareConnectReturnTo(eventId: string) {
  return `event/${eventId}/share?step=0`;
}

export const socialConnectReturnToSchema = z
  .string()
  .regex(
    /^(?:accounts|settings\/accounts|publish\/[a-f0-9-]{36}(?:\?view=compose&step=[0-2])?|event\/[a-f0-9-]{36}\/share(?:\?step=[0-2])?)$/,
  )
  .default('accounts');
