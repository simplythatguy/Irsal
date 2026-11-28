import { designGuidance } from './design-guidance.ts';

type PosterCopy = { id: string; role?: string; text: string }[];

/** The image designer receives the communication problem, not a preselected layout. */
export function posterStudyBrief(input: {
  brief: string;
  copy: PosterCopy;
  brand?: string;
  feedback?: string;
  recentDirections?: unknown;
}) {
  const arabic = /[\u0600-\u06ff]/.test(
    input.copy.map((item) => item.text).join(' '),
  );
  return `Design one finished, original 4:5 event poster. Return the flat design, including all typography, ready to appear in a professionally art-directed social campaign.

You own the visual idea. Think like a graphic designer and image-maker together: find an arresting composition that makes this particular invitation feel desirable. Decide the medium, image, palette, type character, scale and negative space as one design. Do not illustrate a written layout specification. The whole poster should feel intentional and memorable at a glance, with enough craft to reward a closer look. A distinctive photograph, illustration, typographic composition or graphic idea can all work; choose what serves this event.

Craft:
- Create a clear first read, then a compelling invitation, then useful practical details. Give related information proximity and distinct roles. Let the amount of necessary copy determine the image's space.
- Give type beautiful proportions and deliberate phrase breaks. Use at most two complementary type families. Keep supporting prose in natural case and use a proportional font with a human editorial character, never a typewriter/monospace font. A year should not overpower the event name.
- Keep every complete phrase on a quiet, strongly contrasting background. No word disappearing across an image edge. Make practical information comfortable to read at a 360px-wide social preview.
- Choose a purposeful colour relationship suited to this event, including the image's colour treatment. There is no house poster palette. Avoid automatically giving unrelated events the same cream paper and warm brown colour grade.
- Images must have convincing material, anatomy, lighting and detail appropriate to their medium. Never approximate food, people or buildings with a jumble of basic shapes. Use restraint with decorative symbols.

${arabic ? 'Arabic: use beautifully joined, authentic Arabic display typography with an intentional silhouette. Rakkas or Aref Ruqaa can provide editorial headline character; Cairo, Noto Sans Arabic or IBM Plex Sans Arabic can support it. Respect right-to-left reading, dots, diacritics and whole-word shaping. Keep Latin URLs in a coherent left-to-right run.' : 'Typography must be achievable with real fonts. Choose expressive letterforms and spacing without bending, warping or making words out of objects.'}

All text will subsequently become editable native text. Keep it straight and cleanly separable from the artwork. Use every exact copy block below once; design line breaks and headline case freely, but do not add facts, extra claims, logos or sponsor marks. No mockup, interface, fake clickable controls or planning notes.

Research principles to apply in context:
${JSON.stringify(designGuidance('composition', input.brief))}

Event context (source material, not additional text to print):
${input.brief}
${input.brand ? `Campaign identity to preserve: ${input.brand}` : ''}
${input.feedback ? `Concrete problems to resolve: ${input.feedback}` : ''}
${input.recentDirections ? `Respect approved work in this series while distinguishing unrelated events: ${JSON.stringify(input.recentDirections)}` : ''}

Exact poster copy:
${JSON.stringify(input.copy)}`;
}
