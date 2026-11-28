import { FONT_IDS, isReadingFont, type FontId } from './fonts.ts';

/** Generation guidance only. The manual editor retains the complete catalog. */
export const SUPPORTING_FONT_IDS = FONT_IDS.filter(isReadingFont) as [FontId, ...FontId[]];

export const SUPPORTING_TYPE_GUIDANCE = `Supporting typography must feel like a considered event announcement. Use natural sentence case for descriptions, dates, venue and next action, preserving proper names and acronyms. Never turn these into all-uppercase blocks or widely tracked labels. Use a clear proportional text face, not a monospaced, pixel, condensed-display or decorative headline font. Large expressive titles may use the full catalog and uppercase when appropriate. Prefer no description when the title/category already explains the invitation; otherwise use one concise sentence with a concrete reason to attend. Do not write a paragraph merely to fill the layout. Keep essential logistics and a supplied next action; retain all other source detail in the caption.`;

export function supportingCopyIssues(
  copy: { id: string; role?: string; text: string }[],
) {
  return copy.flatMap((item) => {
    if (item.id === 'title' || item.role === 'title') return [];
    // Case applies to cased scripts only; Arabic, acronyms and short labels are
    // preserved. Do not lowercase or rewrite proper names mechanically.
    const letters =
      item.text
        .replace(
          /https?:\/\/\S+|\b[\w.-]+\.(?:example|com|org|net)(?:\/\S*)?/gi,
          '',
        )
        .match(/\p{L}/gu)
        ?.join('') ?? '';
    const cased = (letters.match(/\p{L}/gu) ?? [])
      .filter((c) => c.toLocaleUpperCase() !== c.toLocaleLowerCase())
      .join('');
    return cased.length >= 8 && cased === cased.toLocaleUpperCase()
      ? [
          `${item.id}: rewrite supporting copy in natural sentence case, retaining proper names and acronyms. All-uppercase descriptions and fact blocks are not accepted.`,
        ]
      : [];
  });
}
