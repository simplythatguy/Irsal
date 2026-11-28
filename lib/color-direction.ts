export const COLOR_DIRECTION_GUIDANCE = `Choose colour as a primary design decision, not a finishing tint. Warm off-white grounds, sepia lighting, rust/olive accents and cream paper texture must not be the automatic meaning of professional, editorial, welcoming or premium. A neutral ground is valid when it serves this specific brief or supplied brand. Explore materially different colour relationships among the three concepts: hue, lightness, saturation, relative area and photographic white balance, rather than swapping one accent on the same cream layout. Include a credible chromatic or dark-ground alternative when the brand permits. Do not impose beige grading on every generated photograph or illustration.
Make the dominant field, text and artwork feel intentionally related. Strong colour can provide quiet readable text zones; white space means purposeful empty space, not literally a white background. Compare with recent unrelated designs and avoid repeating their dominant tones and material treatment. Preserve a campaign's approved brand continuity. Select the colour relationship that best communicates the event, with high contrast and a distinct visual character. Do not randomly recolour a finished layout merely to meet a diversity quota.`;

/** Internal colour exploration for the second study, not a user-visible preset. */
export function alternateColorStudy(palette: string[]) {
  const warmLights = palette.filter((value) => {
    const match = /^#([0-9a-f]{6})$/i.exec(value);
    if (!match) return false;
    const n = parseInt(match[1], 16);
    const r = n >> 16,
      g = (n >> 8) & 255,
      b = n & 255;
    return Math.min(r, g, b) >= 185 && r >= g && g >= b && r - b >= 5;
  });
  return warmLights.length
    ? 'The proposed palette includes a warm light neutral. Explore a distinct chromatic or dark dominant field and a matching image colour treatment for this independent study. Keep colours appropriate to the event and any explicit brand. Do not reproduce cream paper, sepia light and muted rust/olive as the default.'
    : 'Explore a clearly different dominant colour relationship and photographic/illustrative treatment from the proposed primary direction while respecting the supplied brand and event. A different accent alone is insufficient.';
}
