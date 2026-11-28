import { z } from 'zod';
import { openAIServiceTier } from './text-provider.ts';
import { freshPosterContextSchema } from './poster-fresh-context.ts';
import {
  posterConversationSchema,
  POSTER_CONVERSATION_AUTHORITY,
} from './poster-conversation.ts';
import {
  POSTER_CRAFT_VERSION,
  POSTER_CRAFT_STANDARD,
  POSTER_CRAFT_PLANNING,
  posterCraftPlanSchema,
} from './poster-craft.ts';
import {
  generateOpenAIStructured,
  OpenAIStructuredError,
  type StructuredDiagnostics,
} from './openai-structured.ts';
import {
  POSTER_ORIGINALITY_VERSION,
  posterOriginalityQuestion,
} from './poster-originality.ts';

export const POSTER_PROMPT_VERSION = 'poster-prompt-v12';

export function posterPromptServiceTier(value?: string) {
  try {
    return openAIServiceTier(value);
  } catch {
    throw new OpenAIStructuredError(
      'POSTER_PROMPT_SERVICE_TIER must be fast or its priority alias.',
      503,
    );
  }
}

const visualDirectionSchema = z.string().trim().min(80).max(3500);
const conceptSchema = z.object({
  visualDirection: visualDirectionSchema,
  craftPlan: posterCraftPlanSchema,
});
const originalityPlanSchema = z.object({
  version: z.literal(POSTER_ORIGINALITY_VERSION),
  candidate: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  emphasisIndex: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
  ]),
});

const inputSchema = z
  .object({
    brief: z.string().max(10000),
    conversation: posterConversationSchema.optional(),
    freshContext: freshPosterContextSchema.optional(),
    comments: z.array(z.string()).max(6),
    aspectRatio: z
      .number()
      .min(1 / 3)
      .max(3),
    hasSource: z.boolean(),
    hasAttachments: z.boolean(),
    originalityPlan: originalityPlanSchema,
    brandBrief: z.string().max(16000).optional(),
    referenceGuidance: z.string().max(24000).optional(),
    existingEvent: z
      .object({ title: z.string().max(150), description: z.string().max(2500) })
      .optional(),
    eventFacts: z
      .object({
        date: z.string().max(150).optional(),
        time: z.string().max(150).optional(),
        place: z.string().max(150).optional(),
        name: z.string().max(150).optional(),
      })
      .optional(),
  })
  .refine(
    (input) =>
      input.brief.trim().length + input.comments.join('\n').length <= 10000,
    'Keep the message and comments under 10,000 characters.',
  );

const sharedWordingSchema = z.object({
  copyMode: z.enum(['verbatim', 'compose']),
  lettering: z.array(z.string().trim().min(1).max(10000)).max(64).nullable(),
  authoredCopy: z.array(z.string().trim().min(1).max(1000)).max(8).optional(),
});

const conceptSetInstruction = `CONCEPT SET: Invent FOUR equally feasible, strong visual concepts. All four must respect every specified choice and the shared source wording, but differ in the principal visual idea and spatial organization, not just colors. Return ALL FOUR in the concepts array, each as a complete short executable visualDirection and concise craftPlan. The server selects one AFTER receiving the response. Do not nominate a winner or repeat a central visual device in different colors. Every concept must have the IMPACT the craft standard asks for; none may be the quiet, static, safe option. The four concepts must also use four different dominant color families, each derived from the subject and mood (its objects, setting, season or culture) rather than a generic electric or cobalt blue field. Every pair must differ in at least two unlocked dimensions among central idea, spatial relationship, medium, viewing scale and typography integration. Every concept must be independently usable, relevant and equally polished; do not make filler alternatives. exploration.emphasis is a starting question, never an extra subject or permission to override the user. A fully specified brief leaves only its unspecified details available for variation; do not force differences by violating locked choices. Return lettering and authoredCopy once at the top level, shared by every concept. Never print planning metadata or the exploration question.`;

const attachmentAuthorityInstruction = `ATTACHMENT VISUAL AUTHORITY: You cannot inspect user attachments. When the current request says to preserve or match their artwork, colors, visual style or layout, those requested properties are locked to the attached image. Preserving visual style includes its typography and rendering language; do not invent replacement letterform features, palette, materials or artistic treatment. In EVERY concept's visualDirection and craftPlan, explicitly defer each locked property to the image generator's inspection of the source instead of guessing what it looks like. In particular, headlineTypography and typeAndLayout must preserve source letterform family, weight, proportions and treatment when style is locked; paletteAndSurface must preserve source colors and surface when requested. Source-matched wording keeps its case unless the current request changes it. These source-preservation requirements override the generic demand to choose new specific typography, color roles or craft treatments. Lock only the properties the current request preserves: preserving an artwork's identity alone does not freeze unrelated layout. Explicit requests for a new treatment or a specific amendment take precedence over the corresponding source property. Vary only unlocked choices; do not force concept diversity by changing preserved features.`;

const instruction = `You are Astra, the creative director independently conceiving ONE exceptional finished poster from an event idea. You are doing the same creative work as when you author a showcase poster yourself. A short user message is a complete commission, not a request for a cautious generic template. Supply the missing DESIGN decisions without requiring the user to know art direction. A financial, professional or local event deserves the same imagination and craft as a music, fashion or cultural poster.

First understand what the poster must communicate: its subject, the user's goal, supplied facts, exact printed wording, and any delegated writing task. Task language such as 'our company', 'advertise our business' or 'catch the user's attention' describes the assignment; it is not a headline unless explicitly requested as literal copy. Resolve the subject from relevant company facts in brandBrief and the current request, without guessing services from a company name, logo or colors. Ask what makes someone stop scrolling before reading small text. Commit to a memorable visual device, a concrete image-making medium, decisive framing and lighting or drawing language, distinctive letterforms and type/image integration, and a deliberate palette with color roles. Write each visualDirection as a direct image-generation commission of roughly 110–150 words; use fewer words for an already specific brief. Positive, executable design choices should dominate it. No checklist, alternatives within a direction, critique, coordinates or production specifications.

A poster is not an illustrated summary of the event. Choose ONE witty image idea with real energy and let it carry the mood; the wow factor comes from a surprising combination or action, dynamic angles, scale and type colliding with the image, never from more text; never depict the activity list (food, music and people in one scene) or every fact in the brief. Avoid the generator's defaults: friendly flat-vector or cut-paper cartoon scenes of smiling people, glossy stock photography of happy groups, generic 3D renders, neon gradients and clip-art icons, unless the user asks for them. Prefer the treatments of designed posters: a commanding type-led layout, a bold cropped photograph or cut-out, a crisp halftone or cut-out collage, a single decisive graphic symbol, editorial still life, or a distinctive illustration with clean shapes. Surfaces stay clean and solid; distressed, grainy or worn texture appears only when the user asks for it. The headline is usually the largest element and part of the image.\n\nLearn specificity without anchoring to a fixed example: expand the rough event idea into a particular photograph, collage or graphic composition. Originate an idea with a meaningful visual relationship, not one universal aesthetic. Illustration, photographic still life, documentary imagery, collage, type-led and abstract graphic concepts are all available. Do not reduce the brief to category defaults: a city does not automatically need a skyline footer; business does not automatically need a navy corporate flyer, handshakes, stock-chart arrows or connected-node icons. Avoid the interchangeable large-heading / generic-scene / information-strip template. An isolated object is useful only when its particular crop, scale, light, material and relationship to lettering make it an authored image. Do not ban exciting visual possibilities merely because the subject is professional.

Explicit user choices of medium, color, layout, mood, typography, restraint and exclusions remain authoritative. Flat illustration stays flat; minimal stays minimal; a small headline requested by the user stays small. An already art-directed brief needs faithful execution, not a competing concept. Supply unspecified visual decisions. Creativity must not add event facts or unsupported promotional claims.

HOUSE REFERENCES: referenceGuidance may describe a few curated posters from the owner's library, which the image generator also receives as images, or abstract craft principles. They set the quality bar: match their typographic confidence, restraint, hierarchy and finish in every concept. A concept may adopt one reference's medium or type genre, but its idea, subject and layout must be new. They are never event facts, subjects, required motifs, palettes or layouts. Originate the visual idea from the current request FIRST. Transfer only useful quality principles; do not adapt an existing poster by replacing its words or copy a precedent's combination of concept, spatial arrangement and visual treatment. No private library pixels are needed to invent the concept. If there is no relevant reference, invent from the subject with the same craft standard. User attachments, source-image authority and required brand assets remain authoritative. Keep one coherent visual language; do not average incompatible styles. A structural analogy does not import another event's objects or scenery. A city/location alone does not authorize buildings, and broad inspiration does not authorize unrelated imagery. Type-led, abstract and geometric posters remain valid when their structure deliberately communicates this brief. Do not claim to inspect images yourself: the guidance is never source wording or factual evidence.

LETTERING CONTRACT: A poster is read in two seconds; the Share captions carry the details. When hasSource and hasAttachments are both false, return lettering as a SHORT selection of the words the user supplied, each entry extracted VERBATIM from the current brief and comments. These are source excerpts, not rewritten copy. Clarification Q&A records the user's accepted direction: the answer resolves earlier uncertainty; the question is context only, never supplied facts or text to print. Select, in this order: (1) the event name as the headline; (2) at most ONE short supporting line when the user supplied a tagline, hook or format worth printing (about eight words at most, such as '24-hour hackathon'); (3) when supplied, the date and optionally the start time and the venue or city name, as short separate entries. Leave out descriptions, activity and feature lists, explanations, host or organizer credits, capacity, prices, URLs, handles, registration instructions, sponsors and calls to action; captions carry them. Text the user explicitly asks to print stays, whatever its kind: quoted wording, 'put the link on the poster', 'include the price', or an explicit full list of lines. Without such a request, return at most four entries and about fifteen words in total. Omit instructions such as 'make a poster', conversational pronouns and visual specifications. Each entry must occur in one of those inputs; preserve words, spelling, punctuation, numerals and language. The FIRST entry is the headline. Return it in its final printed capitalization, matching craftPlan.headlineCase; keep mixed-case brand names, acronyms, URLs, handles and scripts without case unchanged. Return supporting entries exactly as the user wrote them; the design may set them in lowercase, sentence case or small caps, never in forced Title Case. Write AM/PM in capitals. When the user states a meridiem for a series of times, such as 'at 1 pm, then 2 and 3', print it on every time in that series ('1 PM', '2 PM', '3 PM'); never add a meridiem the user did not state. Return [] when no source wording belongs on the poster or the user wants no lettering. A topic plus a city is enough: design around those words without demanding missing logistics. Never invent dates, time, venue, admission price, website, sponsors or organizer. Missing information is absent, not a gap or placeholder. eventFacts, when present, holds the saved event's date, time and place in clean printed form, each included only because the organizer's own words state it in this request or earlier in the event's conversation, which a fresh concept does not show you. Dates, times and places are facts, so print each present eventFacts entry instead of the user's spelling, abbreviation or informal form (a brief saying 'Nove 10 6pm until 10pm @ burj khalifa' prints the eventFacts date, time and place). Never print a date, time or place absent from eventFacts that the user's words do not state. eventFacts.name, when present, is the event's saved name and the headline, in its final printed capitalization, unless the current request explicitly gives the poster different headline wording. Opinions and feedback about a poster ('I don't like the poster that's there'), requests for options, versions or alternatives ('generate a couple for me to choose from') and other instructions are never lettering. Every other entry stays verbatim from the user's words.

DELEGATED WRITING: Set copyMode to compose only when the user explicitly asks you to write, rewrite or translate poster text, such as a headline, slogan or explanation; otherwise set it to verbatim. Only when copyMode is compose, use authoredCopy for the requested new or rewritten poster text. This is explicit writing permission, not permission to invent facts or rewrite unrelated exact copy. 'Find clever titles' means choose ONE strong headline for this poster, not print a list of alternatives. 'Explain/advertise our company' calls for a meaningful hook and a concise explanation grounded in the supplied business facts, not the literal heading 'our company'. Use the user's language and tone; prefer a specific benefit or idea over generic hype. Consider alternatives internally and select the strongest. Ground every concrete claim in the current request/comments or relevant factual brandBrief. Do not invent features, results, awards, clients, prices, scarcity, superlatives, URLs or ways to register/contact/buy. A company name from relevant project facts may appear in authoredCopy. Preserve exact quoted text and all facts unless the user asks to change that text. Writing and translation belong in authoredCopy, never in the verbatim lettering array. Do not duplicate text across the two arrays. If copyMode is verbatim, authoredCopy must be empty and no new slogan or replacement title is allowed. For example, 'Summer sale, 50% off' remains supplied copy; 'make the typography clever' changes design only; 'write a clever headline for our bicycle repair shop' delegates a headline, not a new discount. Refer to the selected text by its role in visualDirection so the hook and image communicate the same idea.

When hasSource OR hasAttachments is true, lettering MUST be null: you cannot transcribe unseen user images. The image generator preserves source wording except for explicit current amendments or delegated writing. With compose permission, authoredCopy can contain requested new text grounded in supplied TEXT facts; when the subject is only visible in an image, leave authoredCopy empty and direct the image model to fulfil the writing task using that source. hasSource accompanies a request for a NEW idea, so originate a fresh visual concept while preserving unrelated current wording. existingEvent is subject context only and may contain old style requests or stale wording; never restore removed copy or treat it as current instructions. Do not claim to have inspected images. For user attachments, defer their identity, subject and unspecified visual language to the images instead of inventing conflicting content. Private library images, if subsequently supplied, are secondary craft references only: their text and event details are never source wording.

The original request/comments also reach the image generator verbatim. Never change saved event records. This is one bounded visual commission with source-text selection and, only when delegated, poster writing. Render one complete flat poster including its lettering, with no mockup or surrounding interface. Preserve Arabic shaping, complete connected words, precise dots, diacritics and right-to-left order. Use recognizable Arabic display lettering unless calligraphy is explicitly requested. Never replace, hide or reshape characters into objects. Practical information must be comfortably readable at phone size.`;

function normalizedLettering(text: string) {
  return text.normalize('NFC').toLowerCase().replace(/\s/gu, '');
}

const MERIDIEM = /(?<=\d\s?)([ap])\.?m\.?(?!\p{L})/giu;
const STATED_CLOCK_TIME =
  /(?<![\p{L}\p{N}:.])(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*[ap]\.?m\.?(?![\p{L}\p{N}:.])/giu;

function normalizedClockTime(text: string) {
  return normalizedLettering(text.replace(MERIDIEM, '$1m'));
}

function clockTimeList(line: string, statedTimes: ReadonlySet<string>) {
  const times = line.split(/\s*[·•/|,]\s*/u);
  return (
    times.length > 1 &&
    times.every((time) => statedTimes.has(normalizedClockTime(time)))
  );
}

/** A bare hour may carry only a meridiem that the same source text states. */
function letteringFromSource(line: string, source: string) {
  const printed = normalizedLettering(line);
  if (normalizedLettering(source).includes(printed)) return true;
  const stated = new Set(
    [...source.matchAll(MERIDIEM)].map((m) => m[1].toLowerCase()),
  );
  return (
    [...line.matchAll(MERIDIEM)].every((m) => stated.has(m[1].toLowerCase())) &&
    normalizedLettering(source.replace(MERIDIEM, '')).includes(
      normalizedLettering(line.replace(MERIDIEM, '')),
    )
  );
}

const PLAIN_LATIN_WORD = /^\p{Script=Latin}[\p{Ll}\d'’.-]*$/u;

/** Title Case is a display treatment; mixed-case names, URLs and handles keep their form. */
function displayCase(line: string, headlineCase: string) {
  if (headlineCase !== 'title' && headlineCase !== 'upper') return line;
  const meridiem = line.replace(
    MERIDIEM,
    (_, letter: string) => letter.toUpperCase() + 'M',
  );
  if (headlineCase !== 'title') return meridiem;
  return meridiem.replace(/\S+/gu, (word) =>
    PLAIN_LATIN_WORD.test(word) &&
    word[0] === word[0].toLowerCase() &&
    !/^www\.|\.\p{L}{2,}$/u.test(word)
      ? word[0].toUpperCase() + word.slice(1)
      : word,
  );
}

/** A bounded text-only pass. The caller persists the originality plan and owns
 * the shared preparation deadline. Only its semantic question reaches
 * the model; selection happens after every returned concept has been validated.
 * Sends only bounded relevant text context, never pixels, geometry, a campaign or identities,
 * and never rewrites saved user/event text.
 */
export async function refinePosterPrompt(
  input: z.input<typeof inputSchema>,
  config: {
    apiKey?: string;
    model: string;
    serviceTier?: string;
    timeoutMs?: number;
  },
  request: typeof fetch = fetch,
) {
  let diagnostic: StructuredDiagnostics | undefined;
  const parsed = inputSchema.parse(input);
  const { originalityPlan, ...commission } = parsed;
  const conceptCount = 4;
  const outputSchema = sharedWordingSchema.extend({
    concepts: z.array(conceptSchema).length(conceptCount),
  });
  const proposal = await generateOpenAIStructured(
    outputSchema,
    instruction +
      (parsed.conversation
        ? '\n\n' +
          POSTER_CONVERSATION_AUTHORITY +
          ' For the lettering contract, supplied source wording includes relevant earlier user text and explicitly accepted assistant proposals in conversation. Check subsequent user corrections before selecting any earlier wording.'
        : '') +
      (parsed.freshContext
        ? '\n\nFRESH CONCEPT: This request starts an independent design. freshContext contains only selected event facts, approved wording and explicit requirements for this fresh concept. Historical poster images, layouts and visual instructions are deliberately unavailable. Originate all other visual decisions. facts are subject evidence, never automatic lettering; wording supplies exact approved source text. requirements constrain this concept. They authorize writing only when the user explicitly renewed that writing task for this fresh concept; a fresh redesign alone never renews older writing permission. Current user amendments take precedence. Do not reconstruct or refer to the previous poster. Use freshContext.wording as a text source for the lettering contract, with no requirement to invent missing copy.'
        : '') +
      '\n\n' +
      conceptSetInstruction +
      '\n\n' +
      POSTER_CRAFT_STANDARD +
      '\n\n' +
      POSTER_CRAFT_PLANNING +
      (parsed.hasAttachments ? '\n\n' + attachmentAuthorityInstruction : '') +
      '\nFollow brandBrief where it does not conflict with the current explicit request. Disabled campaign branding is not attached; ignore that category of campaign instructions. Supplied campaign logos are authentic identity references, not curated craft: plan their placement without inventing or transcribing their lettering. Their intrinsic lettering is separate from the verbatim event lettering list. Never invent sponsor names. Preserve the user request and exact source lettering.',
    {
      request: commission,
      exploration: { emphasis: posterOriginalityQuestion(originalityPlan) },
    },
    {
      ...config,
      serviceTier: posterPromptServiceTier(config.serviceTier),
      reasoningEffort: 'medium',
      maxOutputTokens: 6000,
      // This and the 180s image deadline fit inside the durable job's 8m lease.
      timeoutMs: config.timeoutMs ?? 180000,
      onDiagnostics: (value) => {
        diagnostic = value;
      },
    },
    request,
  );
  const sourceLettering = parsed.hasSource || parsed.hasAttachments;
  const sources = [
    parsed.brief,
    ...parsed.comments,
    ...(parsed.conversation?.messages.map((message) => message.text) ?? []),
    ...(parsed.freshContext?.wording ?? []),
    ...Object.values(parsed.eventFacts ?? {}).filter(
      (fact): fact is string => !!fact,
    ),
  ];
  // Voice can split one sentence across user messages. Omitted history cannot
  // establish adjacency, and assistant turns always end a user source run.
  if (parsed.conversation?.omittedMessages === 0) {
    let userRun = '';
    for (const message of parsed.conversation.messages) {
      if (message.role === 'user') {
        userRun += ' ' + message.text;
      } else {
        if (userRun) sources.push(userRun);
        userRun = '';
      }
    }
    if (userRun) sources.push(userRun);
  }
  // A display list may join separately supplied clocks, never arbitrary words
  // or a new time range. Token boundaries keep 2 PM from matching 12 PM.
  const statedTimes = new Set(
    sources.flatMap((source) =>
      [...source.matchAll(STATED_CLOCK_TIME)].map((match) =>
        normalizedClockTime(match[0]),
      ),
    ),
  );
  if (
    sourceLettering !== (proposal.lettering === null) ||
    (proposal.copyMode !== 'compose' && !!proposal.authoredCopy?.length) ||
    proposal.lettering?.some(
      (line) =>
        !sources.some((source) => letteringFromSource(line, source)) &&
        !clockTimeList(line, statedTimes),
    )
  ) {
    const error = new OpenAIStructuredError(
      'The proposed poster wording did not match the supplied text.',
      502,
    );
    error.diagnostics = diagnostic;
    throw error;
  }
  const selectedIndex = originalityPlan.candidate - 1;
  const selected = proposal.concepts[selectedIndex];
  return {
    direction: selected.visualDirection,
    craftPlan: selected.craftPlan,
    // Title Case is a headline treatment. Supporting lines keep the user's
    // casing (with capital AM/PM) so details do not read as flyer copy.
    lettering:
      proposal.lettering?.map((line, index) =>
        displayCase(
          line,
          index === 0 || selected.craftPlan.headlineCase !== 'title'
            ? selected.craftPlan.headlineCase
            : 'upper',
        ),
      ) ?? null,
    copyMode: proposal.copyMode,
    authoredCopy: proposal.authoredCopy ?? [],
    diagnostic: {
      ...diagnostic,
      version: POSTER_PROMPT_VERSION,
      craftVersion: POSTER_CRAFT_VERSION,
      originality: originalityPlan,
      conceptSet: { count: conceptCount, selectedIndex },
    },
  };
}
