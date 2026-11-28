import { z } from 'zod';

// Distilled craft defaults, not raw review notes, identities or event examples.
// A typed plan makes the handoff inspectable; it cannot certify rendered pixels.
export const POSTER_CRAFT_VERSION = 'poster-craft-v6';
export const posterCraftPlanSchema = z.object({
  concept: z.string().trim().min(24).max(350),
  typeAndLayout: z.string().trim().min(24).max(450),
  headlineTypography: z.string().trim().min(24).max(350),
  paletteAndSurface: z.string().trim().min(24).max(350),
  readability: z.string().trim().min(24).max(350),
  referenceUse: z.string().trim().min(24).max(350),
  headlineCase: z.enum(['title', 'upper', 'source', 'none']),
  supportingMeasure: z.enum([
    'narrower-than-title',
    'asymmetric',
    'user-directed',
    'no-supporting-copy',
  ]),
  textSeparation: z.enum(['space-and-scale', 'user-requested-rule']),
});
export type PosterCraftPlan = z.infer<typeof posterCraftPlanSchema>;

export const POSTER_CRAFT_STANDARD = `POSTER CRAFT DEFAULTS
Apply these defaults to unspecified design choices. The current user's explicit style, color, casing, restraint and content instructions, authentic branding and supplied visual references take precedence.
RESTRAINT IN WORDS: A poster is a headline and one idea, not a flyer. Let the headline dominate, often a third of the canvas or more, and keep the few supporting lines small and grouped. Do not illustrate the event's activity list. Avoid default cartoon scenes of smiling people, glossy stock photography and generic 3D renders unless requested.
IMPACT: Restraint is about wording, never energy. Every poster needs a wow factor that stops the scroll. Build it from a witty visual idea, such as two subject objects fused into one image (a TV remote as the pole of a checkered flag), an object acting on the layout (a cursor dragging a window open) or a graphic force aimed at the title (arrows converging on it). Give it energy: strong diagonals, motion and action marks, elements flying, bursting or breaking the frame, extreme scale contrast, crops that run off the edge, and lettering that collides with, overlaps or wraps the image. Use saturated, confident color chosen for this subject; do not fall back on an electric or cobalt blue background by habit. Cut-out photo collage with halftone dots and sticker borders, bold graphic illustration and monumental type are strong vehicles. A centered, static object on a plain field under a neat title is dead; never settle for it.
CONCEPT: Build one memorable, immediately understandable idea for the actual subject and mood. Give each major shape or object a recognizable identity or a clear compositional purpose. Abstract geometry can be striking when its rhythm, grouping or image/type relationship communicates the idea; unrelated blobs, broken ribbon-like forms, arbitrary furniture and location-triggered buildings cannot stand in for a concept. Naming a metaphor is not enough: specify the visible features that make it recognizable without an explanation. Keep contours, connections and repeated linework coherent, without detached parts or spurious joins. When a person is central, make their expression, gaze and action communicate the event's purpose. Minimal can still be inventive through crop, scale, lighting, material and typography; do not answer criticism of generic design by adding clutter.
SURFACE AND PALETTE: Choose a deliberate background that belongs to the concept: a bold color field, a convincing scene or material, clean white, or a genuinely subtle near-white. Do not default to a flat visibly beige/off-white sheet; explicitly requested cream, ivory or brand colors remain valid. Use a cohesive palette with distinct roles and repeat its key colors across artwork and type. Vibrance must fit the mood; calm or premium need not mean lifeless, and colorful need not mean unrelated colors on every word.
CLEAN SURFACES: By default render backgrounds, artwork and lettering as clean, solid surfaces: flat or smoothly shaded color, crisp edges and sharp letterforms. Deliberate graphic effects are welcome when they serve the idea: stripes, dots, checks, halftone patterns, outlines, drop shadows, gradients, glow, chrome, or subject-specific lettering such as bubbly letters for a bubble event. Never add distressed or aged surface texture, including film or paper grain, grit, speckle, noise, worn, cracked or patchy ink, rough letterpress, woodcut, linocut or risograph wear, paper fibers, folds, stains or scratches, to the background or the lettering unless the user explicitly asks for that texture or a vintage/printed look. Photographs stay sharp and clean, without added grain.
TYPOGRAPHY: Match letterform shape, curvature, weight, effects and movement to the image and the event's tone. Commit to visible letterform features, not just the adjectives clean, modern, elegant or readable. Intimate, reflective photography benefits from graceful stroke modulation, refined serif details or a specifically characterized humanist face; a default bold office neo-grotesque loses that mood. Energetic geometric imagery can justify forceful condensed or modular lettering. Give Arabic the same expressive display craft as Latin, with correct joined words, dots and reading order; generic office lettering is not the automatic Arabic solution. Establish a dominant title and a complementary, comfortably readable supporting face. For Latin headlines default to Title Case or ALL CAPS; source casing applies to explicit lowercase/exact-case requests, stylized names, acronyms and source-image wording. Never change words, spelling, URLs or Arabic characters to achieve a case treatment.
COMPOSITION: Treat image and type as one composition. Respond to the artwork's contours, perspective and orientation where readability permits. Meaningful overlap can bring a poster to life, but no essential letter may become ambiguous. Use the whole canvas deliberately, with balanced breathing room and clear groups rather than scattered or bottom-crammed details. For centered title/description groups, wrap the description into lines whose combined block is no wider than the title, even when its type is smaller. With a short one-word title and a longer description, use an asymmetric text composition by default: align both groups to a shared side edge or place the supporting group separately. Do not default to a centered title/subtitle stack in that case. A current explicit request for centering takes precedence; then reflow the description rather than shrinking it. Break supporting copy into readable lines and a coherent measure. Separate title and details using uninterrupted empty space, scale, weight or color. Keep those separations unruled: no added divider strokes, underlines or hairlines, including inside cards and badges, unless the user explicitly requested a rule. Lines belonging to the actual subject remain valid.
READABILITY: Plan quiet, contrasting areas for every text group, including text over photographs. Keep decorations out of those areas or integrate them without obscuring words. The headline must read at thumbnail size. Supporting lines may be small, like a designed gallery or festival poster, but stay readable on a phone at full screen. Give the most important wording the strongest contrast and scale. A decorative accent must not steal that emphasis. Print the selected lettering exactly and nothing else; other event details belong in captions.`;

export const POSTER_CRAFT_PLANNING = `Return a compact craftPlan alongside visualDirection. These are executable design decisions for ONE composition, not a self-rating or a claim that an image passed review. Avoid repeating visualDirection verbatim.
- concept: identify the focal subject/device, its recognizable construction and why it communicates this brief; for abstraction state the intelligible relationship.
- typeAndLayout: specify letterform character matched to the subject/mood, title-to-detail hierarchy, alignment/line measure, use of the canvas and readable image/type integration.
- headlineTypography: choose visible stroke contrast, proportions, terminals, curvature or a clean effect and explain their relationship to the artwork and mood. A generic font category plus "clean/modern" is not a decision. A requested small title stays small, with character supplied through its letterforms.
- paletteAndSurface: specify color roles, the actual background treatment/material and its purpose; resolve warm neutrals intentionally rather than as a default. Keep surfaces clean and solid unless the user asked for texture; name any deliberate pattern or effect.
- readability: specify where every required text group will sit, what creates contrast, what stays clear of lettering, and how dense details retain readable size.
- referenceUse: name the useful relationships to borrow and incompatible motifs/treatments to leave behind. If no private references are supplied, originate these choices; unseen user attachments remain the subject/style authority.
- headlineCase: the headline's casing only. title or upper by default for Latin; source for an explicit casing request, source-image lettering or a script without case; none for text-free artwork. Supporting lines keep the user's casing. Mixed-case brand names, acronyms and URLs keep their source form regardless.
- supportingMeasure: narrower-than-title for a centered description (specify readable wrapping), asymmetric for a deliberately different alignment, user-directed only when the user explicitly asks for a different width relationship, or no-supporting-copy. A centered description may not extend wider merely because it uses a smaller font. For a one-word title with a longer description, select asymmetric unless the user explicitly requested centering. Make that side alignment concrete in typeAndLayout and visualDirection; do not rely on the renderer to rescue a narrow centered stack through smaller text.
- textSeparation: space-and-scale unless the user explicitly requested a title-description rule. This includes lettering printed on objects, cards and badges; their physical edges are not text separators.
Use concise complete sentences in the string fields. Before returning, reconcile these fields with one another, visualDirection, the original brief and the selected lettering. Resolve all requiredCorrections inside this same design. Do not claim pixel quality has been verified.`;

export function posterCraftPlanPrompt(plan: PosterCraftPlan) {
  const parsed = posterCraftPlanSchema.parse(plan);
  const measure = {
    'narrower-than-title':
      'Wrap centered supporting copy into a block no wider than the title. Keep its size readable; reflow lines or widen the headline instead of miniaturizing details.',
    asymmetric:
      'Use the resolved asymmetric text alignment; do not replace it with a narrow centered title above a wider centered description.',
    'user-directed':
      'Use the width/alignment relationship explicitly requested by the user.',
    'no-supporting-copy': 'There is no supporting copy to add.',
  }[parsed.supportingMeasure];
  const separation =
    parsed.textSeparation === 'space-and-scale'
      ? 'Use clear unruled space and scale changes between text groups. No decorative separator line, underline or hairline, including on cards/badges.'
      : 'Include only the text-separation rule explicitly requested by the user.';
  return `\nRESOLVED CRAFT PLAN (${POSTER_CRAFT_VERSION})\n${JSON.stringify(parsed)}\nEXECUTION: ${measure} ${separation}\nHeadline letterform construction: ${parsed.headlineTypography}\nThe plan describes visual treatment, never additional printed copy. User instructions and the final lettering contract remain authoritative.`;
}
