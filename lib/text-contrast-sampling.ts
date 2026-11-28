export type ContrastBand = {
  samples: number;
  poor: number;
  busy: number;
  segments: Map<number, { samples: number; poor: number }>;
};

export function contrastBand(): ContrastBand {
  return { samples: 0, poor: 0, busy: 0, segments: new Map() };
}

/** Short glyph-sized spans prevent a vanished word being hidden by a line average. */
export function recordContrast(
  band: ContrastBand,
  segment: number,
  poor: boolean,
  busy: boolean,
) {
  band.samples++;
  if (poor) band.poor++;
  if (busy) band.busy++;
  const local = band.segments.get(segment) ?? { samples: 0, poor: 0 };
  local.samples++;
  if (poor) local.poor++;
  band.segments.set(segment, local);
}

export function unreadableSpan(band: ContrastBand) {
  return [...band.segments.values()].some(
    (span) => span.samples >= 20 && span.poor / span.samples > 0.35,
  );
}
