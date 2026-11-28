import { dimensions, type Format, type PosterDocument } from './document.ts';
import { campaignDirection, type CampaignContext } from './campaign-brand.ts';
import { regionBounds, type ImageComment } from './image-comments.ts';
import {
  POSTER_CONVERSATION_AUTHORITY,
  type PosterConversation,
} from './poster-conversation.ts';
import type { FreshPosterContext } from './poster-fresh-context.ts';
import {
  POSTER_CRAFT_STANDARD,
  posterCraftPlanPrompt,
  type PosterCraftPlan,
} from './poster-craft.ts';

export function imageOutputSize(width: number, height: number) {
  if (
    !Number.isFinite(width + height) ||
    width <= 0 ||
    height <= 0 ||
    width / height < 1 / 3 ||
    width / height > 3
  )
    throw Error('Choose a canvas aspect ratio between 1:3 and 3:1.');
  const scale = Math.min(
    Math.sqrt(4194304 / (width * height)),
    3840 / Math.max(width, height),
  );
  let w = Math.round((width * scale) / 16) * 16;
  let h = Math.round((height * scale) / 16) * 16;
  if (w > h * 3) h = Math.ceil(w / 3 / 16) * 16;
  if (h > w * 3) w = Math.ceil(h / 3 / 16) * 16;
  return `${w}x${h}`;
}
export function imageDocument(
  url: string,
  format: Format,
  customSize?: { width: number; height: number },
): PosterDocument {
  const layer = {
    id: 'poster-image',
    name: 'Poster',
    type: 'image' as const,
    role: 'artwork' as const,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    color: '#ffffff',
    src: url,
    fit: 'cover' as const,
  };
  return {
    version: 1,
    renderMode: 'image',
    background: '#ffffff',
    layers: [layer],
    overrides: { [format]: [layer] },
    preparedFormats: [format],
    ...(customSize ? { customSize } : {}),
  };
}
export function posterImageSource(doc: PosterDocument, format: Format) {
  if (doc.renderMode !== 'image') return undefined;
  const layers = doc.overrides[format] ?? doc.layers;
  return layers.length === 1 && layers[0].type === 'image'
    ? layers[0].src
    : undefined;
}
export function requestsNewPoster(brief: string) {
  brief = brief.replace(/"[^"\n]*"|(?<!\p{L})'[^'\n]*'|“[^”\n]*”/gu, '');
  if (
    /\b(?:don't|do not|without)\b.{0,45}\b(?:new|different|another)\b.{0,20}\b(?:poster|design|idea|concept|style)\b/iu.test(
      brief,
    )
  )
    return false;
  const newDesign =
    /\b(?:new|different|another|fresh)\s+(?:posters?|designs?|ideas?|concepts?)\b|\bstart\s+(?:over|fresh|from scratch)\b|\b(?:something|poster|design)\s+(?:(?:completely|totally|entirely)\s+)?different\b|\b(?:redesign|reimagine)\b.{0,30}\b(?:poster|design|everything|whole|entire)\b|(?:تصميم|فكرة|ملصق)\s+(?:جديد|جديدة|مختلف|مختلفة)/iu.test(
      brief,
    );
  if (newDesign) return true;
  // A local type/subject style change is still an edit to that item.
  if (
    /\b(?:font|typeface|typography|title|heading|logo|icon|lettering)\b.{0,35}\bstyle\b|\bstyle\b.{0,25}\b(?:of|for|on)\s+(?:the\s+)?(?:font|typeface|typography|title|heading|logo|icon|lettering)\b/iu.test(
      brief,
    )
  )
    return false;
  return /\b(?:(?:completely|totally|entirely)\s+different|new|another|fresh)\s+(?:visual\s+|design\s+|art\s+)?style\b|\b(?:change|switch|transform)\b.{0,35}\b(?:overall|entire|whole)\s+(?:visual\s+)?style\b|(?:أسلوب|ستايل)\s+(?:جديد|مختلف)/iu.test(
    brief,
  );
}
export function imageDesignPrompt(input: {
  brief: string;
  editing: boolean;
  adapting?: boolean;
  format: Format;
  document: PosterDocument;
  comments: (ImageComment & { cropUrl?: string })[];
  textComments?: string[];
  annotated: boolean;
  hasSource: boolean;
  refinedDirection?: string;
  craftPlan?: PosterCraftPlan;
  lettering?: string[] | null;
  authoredCopy?: string[];
  copyMode?: 'verbatim' | 'compose';
  referenceDirection?: string;
  history?: { role: string; text: string }[];
  conversation?: PosterConversation;
  freshContext?: FreshPosterContext;
  campaignContext?: CampaignContext;
  logoReferences?: { role: string; reference: number }[];
}) {
  const size = dimensions(input.document, input.format);
  // A format operation has no creative brief. The approved image is the sole
  // content authority; chat drafts, new branding and copywriting stay out.
  if (input.adapting)
    return `Adapt the FIRST reference, the complete approved poster, to ${size.width}:${size.height} proportions. This is a layout-only size adaptation of the SAME poster.\nPreserve ALL existing content: every word, letter, punctuation mark, numeral, language, date, price, URL, contact detail, company name, logo, subject and meaningful artwork. Preserve the same colors, illustration/photo treatment, typography and visual identity. Do not rewrite, translate, improve, shorten, replace, add or remove content. Do not invent a new title or apply an earlier chat request again. The source poster itself is the complete and authoritative content; do not restore wording from older event records or project descriptions.\nOnly reposition, uniformly scale and reflow the existing elements to fit the new canvas. Line breaks and spacing may change without changing any characters or reading order. Keep logos intact and all text readable. Extend only plain background or existing texture as needed. Preserve the exact number of depicted people and objects, including background props. Do not duplicate or mirror an object, or add another instance to complete the scene or fill newly available space. Do not crop out words, logos or meaningful subjects, stretch artwork, create new decorative subjects, or redesign the concept.\nReturn one complete flat poster at the requested proportions, with the same content in a layout that fits. No mockup, border, annotations, extra copy or alternatives.`;
  const instructions = input.editing
    ? `Edit the FIRST reference image, which is the complete original design. The current user request and numbered comments are the required changes, not suggestions. Make each requested change clearly visible in the returned image. The source shows the BEFORE state; do not return an unchanged copy.\nOnly preserve features the user has NOT asked to change. For typography changes, redraw the requested lettering in the requested typeface, weight, size or treatment; preserving its words does not mean preserving its appearance. For color changes, replace the specified colors. For moving or resizing, change the actual position or scale and repair the vacated area. For replacement, remove the original item and draw the requested replacement. For removal, erase the entire named or selected item and reconstruct the background; retaining event facts or visual identity must never prevent an explicitly requested removal. These instructions apply to artwork and text alike.\nPreserve unrelated artwork and wording after satisfying the requested changes. Existing lettering is part of the image: keep it unless the user asks to change it. The selected area identifies what to edit; it is not a restriction on the amount of change required. Return the complete finished design at ${size.width}:${size.height} proportions, never just a crop. Do not add comment pins, selection outlines, interface controls or annotations to the result.`
    : `Create one exceptionally well art-directed, finished graphic design from the user's brief at ${size.width}:${size.height} proportions. Render the actual flat graphic, not a mockup, wall photograph or collection of options. Resolve the composition, typography, imagery, color and negative space as one complete image. Print the selected wording exactly; do not invent dates, venues, sponsors or claims. Match the requested visual style and supplied references. Make the headline dominant and keep the few supporting lines small, quiet and readable on a phone. Use expressive, deliberate typography and a meaningful type/image relationship, not an automatic centered heading over a generic scene. Preserve Arabic shaping, dots, diacritics and reading order when present. This image is the final deliverable, including its lettering. ${input.hasSource ? 'The FIRST reference is the previous poster, provided ONLY for event facts and wording. It is NOT a style or layout reference. Create a completely different visual concept, composition, typography and image treatment in the newly requested style. Do not reproduce its old design or just recolor it. The current request may also replace or remove previous wording.' : ''}`;
  let reference = input.annotated ? 3 : 2;
  const comments = input.comments.map((comment, index) => ({
    number: index + 1,
    instruction:
      comment.text.trim() ||
      'Apply the current user request to this selected area.',
    target: comment.points ? 'selected region' : 'item at pin',
    normalizedLocation: comment.points
      ? regionBounds(comment.points)
      : comment.point,
    ...(comment.cropUrl ? { detailReference: reference++ } : {}),
  }));
  const history = input.editing
    ? (input.history ?? [])
        .filter(
          (message) =>
            message.role === 'user' &&
            message.text.trim() !== input.brief.trim(),
        )
        .slice(-2)
    : [];
  const conversation = input.conversation
    ? `\nSAVED EVENT CONVERSATION\n${POSTER_CONVERSATION_AUTHORITY}\n${input.editing ? 'The source poster is the approved current state. Use earlier messages only to resolve the current follow-up; do not repeat old edits, restore removed copy, or override source wording without a current user amendment.' : input.hasSource ? 'This is a new concept. Resolve its requested visual direction from the relevant earlier discussion and latest user corrections. The source poster remains authoritative for existing wording and facts unless that discussion explicitly amends them; never restore removed copy or treat its old layout as a style requirement.' : 'Resolve the complete poster subject and still-current requirements from the relevant discussion before generating.'}\n${JSON.stringify(input.conversation)}\n`
    : '';
  const freshContext = input.freshContext
    ? `\nFRESH CONCEPT CONTENT\nThis is an independent design. The previous poster and its visual directions are unavailable. Invent the visual concept from the current request and these selected text requirements. facts are event subject evidence, not automatic printed copy; wording is approved source copy. requirements are explicit constraints for this fresh concept. Preserve supplied wording unless the current request changes it. Never invent missing logistics or reconstruct the previous design.\n${JSON.stringify(input.freshContext)}\n`
    : '';
  const direction =
    (input.campaignContext
      ? `\nCAMPAIGN DETAILS\n${campaignDirection(input.campaignContext)}\n${input.logoReferences?.length ? `SUPPLIED BRAND LOGOS (not curated craft references): ${JSON.stringify(input.logoReferences)}. Reproduce each authentic logo faithfully, including its original lettering. Do not substitute or invent marks. Brand colors apply to the poster, not recoloring logos unless asked.` : ''}\n${input.editing ? 'For this edit, use campaign direction only within the requested changes. Preserve the approved poster elsewhere; attaching brand references alone is not a request to change unrelated content.' : 'Make an original design within this shared direction.'}\n`
      : '') +
    (!input.editing && input.refinedDirection
      ? `\nREFINED VISUAL BRIEF\nUse this to resolve visual choices and integrate the selected poster wording below. The original request, numbered comments and the user's own references take precedence. Attached campaign requirements also take precedence over conflicting choices in this generated brief, unless the current user request explicitly overrides them. Facts come from the original request, source poster and relevant project context; generated directions are not factual evidence. Never print these directions as copy.\n${input.refinedDirection}\n`
      : '');
  const references = input.referenceDirection
    ? `\n${input.referenceDirection}\n${input.refinedDirection ? "The refined visual brief was planned with these references in view. Use the actual references to ground its quality: hierarchy, scale, spacing, typography and finish. Resolve them into one coherent design for the current subject, not a blend of whole posters. Never import unrelated buildings, scenery, objects or wording from examples. The user's explicit instructions and own attachments remain authoritative." : ''}`
    : '';
  const logoLettering = input.logoReferences?.length
    ? ' The supplied campaign and sponsor logos are an exception: preserve their authentic intrinsic lettering, unless the current request explicitly excludes it. Do not invent sponsor names or reproduce curated-reference marks.'
    : '';
  const lettering =
    input.editing || input.lettering === undefined
      ? ''
      : input.lettering === null
        ? `\nFINAL LETTERING CONTRACT\nUse the source poster's wording and the current user's explicit text amendments. Use wording from user attachments only when the user requests it. ${input.copyMode === 'compose' ? 'The user also delegated poster writing. Apply the selected authored copy below only to the requested writing roles, preserving unrelated source text. If no authored copy is supplied because the subject is only visible in a user image, fulfil the requested writing task from that source without inventing facts. Choose one headline, not a list of alternatives.' : ''} Never take wording, logos, dates, times or venues from CURATED craft references. Do not fill missing information with invented facts, filler text or placeholders.\n`
        : `\nFINAL LETTERING CONTRACT\nThe complete selected wording to print is this JSON list:\n${JSON.stringify([...(input.authoredCopy ?? []), ...input.lettering])}\n${input.lettering.length || input.authoredCopy?.length ? 'Render every entry, preserving all its words and characters. Print each entry with exactly the capitalization listed: the list already applies the design casing and preserves casing required by explicit exact-case, lowercase or uppercase instructions, source-image wording, authentic brand names, acronyms and URLs. Do not lowercase listed capitals; only an upper headlineCase in the craft plan may set unprotected Latin headline words in capitals. Line breaks and typographic spacing may adapt without changing words. Print nothing else.' : 'The user requested artwork without lettering. Print no text.'}\nMissing dates, times, venues, prices, websites, slogans, sponsors and CTAs are intentionally absent. Omit them entirely, including placeholders and calendar/location/people icon rows for missing details. Compose for the actual amount of selected text; do not reserve an event-information strip that invites invented content. This lettering contract overrides any writing visible in curated references or suggested by a generic event template.\n`;
  const authored =
    input.lettering === null && input.authoredCopy?.length
      ? `\nSELECTED AUTHORED COPY\n${JSON.stringify(input.authoredCopy)}\nRender this text for the writing roles requested by the user. Do not print the assignment itself as a heading.\n`
      : '';
  // Resolve craft after reference observations, before authoritative wording.
  // Ordinary edits and the early format path retain their source-only scope.
  const craft = input.editing
    ? ''
    : '\n' +
      POSTER_CRAFT_STANDARD +
      (input.craftPlan ? posterCraftPlanPrompt(input.craftPlan) : '');
  return `${instructions}\n${input.editing ? 'Scope each change to the named or selected item. For example, changing the heading typeface does not authorize changing the smaller event-details typography.' : ''}\n${input.annotated ? 'The SECOND reference is an annotated guide to the first image. Numbered pins and outlined regions identify the comments. Further detail crops provide close-up context only; do not copy their framing or annotations into the final design.' : ''}${input.editing ? `\nEarlier user requests are background context only, not edits to repeat. Use them only to resolve an ambiguous follow-up. The source image is the current state. Ignore any old instruction that conflicts with the current request or comments:\n${JSON.stringify(history)}` : ''}${conversation}${freshContext}${direction}\nClarification Q&A in the request records the user's accepted direction. The latest answer resolves earlier uncertainty. Questions are context only, never wording to print, factual evidence or extra changes.\nCURRENT USER REQUEST — apply now:\n${input.brief.trim() || 'Apply every numbered comment below.'}\nNUMBERED COMMENTS — apply every instruction (coordinates are fractions of image width/height):\n${JSON.stringify(comments)}${input.textComments?.length ? `\nCURRENT TEXT COMMENTS (no previous poster regions apply):\n${JSON.stringify(input.textComments)}` : ''}${references}${craft}${lettering}${authored}${logoLettering}\nDeliver the complete resulting poster with all the requested changes visible.`;
}
