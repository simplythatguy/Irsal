/** How many fresh posters one request for options may make. */
export const MAX_POSTER_CHOICES = 4;

/** One poster of a set to choose from: its own durable request and the canvas it fills or adds. */
export type PosterChoiceSlot = {
  index: number;
  requestId: string;
  canvasId: string;
  /** The first poster of an event fills its empty canvas; the rest are added beside it. */
  inPlace: boolean;
};

async function derivedUuid(seed: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed)),
  ).slice(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Every poster's request and canvas ID derive from the one accepted assistant request, so a replayed
 * command reconciles the same durable jobs instead of paying for new ones.
 */
export async function posterChoiceSlots(
  requestId: string,
  count: number,
  /** The event's empty canvas when it has no poster yet. */
  emptyCanvasId?: string,
): Promise<PosterChoiceSlot[]> {
  return Promise.all(
    Array.from({ length: Math.min(MAX_POSTER_CHOICES, Math.max(2, count)) }, async (_, index) => ({
      index,
      requestId: index ? await derivedUuid(`${requestId}:choice:${index}`) : requestId,
      canvasId:
        !index && emptyCanvasId ? emptyCanvasId : await derivedUuid(`${requestId}:choice-canvas:${index}`),
      inPlace: !index && !!emptyCanvasId,
    })),
  );
}
