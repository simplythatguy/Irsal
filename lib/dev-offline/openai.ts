// Deterministic stand-in for the OpenAI Responses API in keyless local
// development. Replies are fixed shapes that satisfy each caller's own
// validation, so the real code paths run unchanged.
import { z } from 'zod';
import { briefSchedule, parseBrief, type Brief } from './brief.ts';

const itemSchema = z.record(z.string(), z.unknown());
const bodySchema = z.object({
  instructions: z.string().optional(),
  input: z.array(itemSchema).default([]),
  tools: z.array(itemSchema).optional(),
  text: z
    .object({
      format: z
        .object({
          type: z.string(),
          schema: z
            .object({
              properties: z.record(z.string(), itemSchema).default({}),
            })
            .optional(),
        })
        .optional(),
    })
    .optional(),
});
type Body = z.infer<typeof bodySchema>;
type Item = z.infer<typeof itemSchema>;

/** The JSON payload a structured caller serialized as its first input text. */
type Payload = Record<string, unknown>;

const completed = (output: Item[]) =>
  Response.json({
    id: 'resp_dev_offline',
    object: 'response',
    status: 'completed',
    output,
  });

const message = (text: string): Item => ({
  type: 'message',
  role: 'assistant',
  content: [{ type: 'output_text', text }],
});

const rejected = (detail: string) =>
  Response.json(
    {
      error: {
        message: `Offline development has no reply for ${detail}.`,
        type: 'invalid_request_error',
        code: null,
      },
    },
    { status: 400 },
  );

const record = (value: unknown): Payload =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Payload)
    : {};
const asText = (value: unknown) => (typeof value === 'string' ? value : '');
const strings = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

// ---------------------------------------------------------------- lettering

/** First case-insensitive occurrence of `needle`, returned as the source spells it. */
function excerpt(source: string, needle: string) {
  const index = needle.trim()
    ? source.toLowerCase().indexOf(needle.trim().toLowerCase())
    : -1;
  return index < 0
    ? undefined
    : source.slice(index, index + needle.trim().length);
}

function userTurns(conversation: unknown) {
  const messages = record(conversation).messages;
  return (Array.isArray(messages) ? messages : [])
    .map(record)
    .filter((turn) => turn.role === 'user')
    .map((turn) => asText(turn.text))
    .reverse();
}

/** Short selection: the verbatim title, then the stated date, time and venue, in the saved
 * event's clean form when the request carries eventFacts. Every entry is a substring of a
 * permitted source, as the commission's lettering contract requires. */
function sourceLettering(request: Payload) {
  const brief = asText(request.brief);
  const wording = strings(record(request.freshContext).wording);
  const sources = [
    brief,
    ...strings(request.comments),
    ...userTurns(request.conversation),
    ...wording,
  ];
  const known = asText(record(request.existingEvent).title);
  const briefs = sources.map(parseBrief);
  // A stated date, time or place prints in the saved event's clean form when the caller sends it,
  // and a named event's headline is its saved name, never a sentence about the poster.
  const facts = record(request.eventFacts);
  const title =
    asText(facts.name).trim() ||
    (sources.map((source) => excerpt(source, known)).find(Boolean) ??
      wording[0] ??
      briefs[0]?.title);
  const first = (pick: (brief: Brief) => string | undefined) =>
    briefs.map(pick).find(Boolean);
  // A saved fact arrives only when the organizer's words state it, earlier in the conversation
  // too, which a fresh concept's commission does not carry.
  const clean = (stated: string | undefined, saved: unknown) =>
    asText(saved).trim() || stated;
  const lettering = [
    title,
    clean(first((brief) => brief.date?.text), facts.date),
    clean(first((brief) => brief.time?.text), facts.time),
    clean(first((brief) => (brief.venue !== title ? brief.venue : undefined)), facts.place),
  ].filter((line): line is string => !!line);
  return [...new Set(lettering)].slice(0, 4);
}

// ---------------------------------------------------------------- commission

const CONCEPTS = [
  {
    color: 'tomato red and warm cream',
    idea: 'a monumental type-led layout where the headline is cropped off the right edge and a single oversized arrow drives diagonally into it',
    headlineCase: 'upper',
    supportingMeasure: 'asymmetric',
  },
  {
    color: 'deep forest green and electric lime',
    idea: 'a cut-out photo collage with crisp halftone dots and white sticker borders, the subject bursting through the headline',
    headlineCase: 'title',
    supportingMeasure: 'narrower-than-title',
  },
  {
    color: 'violet and soft peach',
    idea: 'one decisive graphic symbol at extreme scale, rotated on a strong diagonal so the lettering wraps its edge',
    headlineCase: 'title',
    supportingMeasure: 'asymmetric',
  },
  {
    color: 'sunflower yellow and ink black',
    idea: 'stacked condensed lettering with motion streaks, the words colliding with a bold cropped object flying through the frame',
    headlineCase: 'upper',
    supportingMeasure: 'narrower-than-title',
  },
] as const;

/** A first poster's colours; fresh concepts use the CONCEPTS colours, so a poster made to
 * replace one never comes back in its colour. */
const FIRST_COLORS = [
  'deep navy and warm cream',
  'dark teal and sand',
  'plum and blush',
  'burnt orange and cream',
];

function commission(payload: Payload) {
  const request = record(payload.request);
  const fresh = !!request.freshContext;
  const hidden = request.hasSource === true || request.hasAttachments === true;
  const lettering = hidden ? null : sourceLettering(request);
  const subject = lettering?.[0] ?? 'this event';
  return {
    copyMode: 'verbatim',
    lettering,
    concepts: CONCEPTS.map((base, index) => ({ ...base, color: fresh ? base.color : FIRST_COLORS[index]! })).map((concept) => ({
      visualDirection: `A finished poster for ${subject}: ${concept.idea}. A clean solid ${concept.color} palette with sharp letterforms, strong contrast and generous breathing room around the supporting details.`,
      craftPlan: {
        concept: `The focal device is ${concept.idea}.`,
        typeAndLayout:
          'The headline dominates the canvas while the short supporting lines sit together in one quiet group.',
        headlineTypography:
          'Heavy display letterforms with tight spacing and crisp terminals that echo the energy of the artwork.',
        paletteAndSurface: `A clean solid ${concept.color} palette, with the brighter color reserved for the headline.`,
        readability:
          'Every text group sits on a calm flat area with strong contrast and stays readable at phone size.',
        referenceUse:
          'No private references were supplied, so every choice originates from this brief.',
        headlineCase: lettering?.length ? concept.headlineCase : 'none',
        supportingMeasure:
          (lettering?.length ?? 0) > 1
            ? concept.supportingMeasure
            : 'no-supporting-copy',
        textSeparation: 'space-and-scale',
      },
    })),
  };
}

/** A fresh concept keeps the saved title as approved wording when the
 * organizer's own words contain it; everything else starts empty. */
function freshContext(payload: Payload) {
  const title = asText(record(payload.existingEvent).title);
  const wording = [asText(payload.brief), ...userTurns(payload.conversation)]
    .map((source) => excerpt(source, title))
    .find(Boolean);
  return { facts: [], wording: wording ? [wording] : [], requirements: [] };
}

// ---------------------------------------------------------------- caption

function caption(payload: Payload, body: Body) {
  const title = asText(record(payload.event).title).trim();
  const budget = Number(
    body.text?.format?.schema?.properties.caption?.maxLength ?? 2200,
  );
  const lines = title
    ? [`Join us for ${title}.`, 'Save the date and bring a friend.']
    : ['Join us.', 'Save the date and bring a friend.'];
  const full = lines.join(' ');
  return {
    caption: (full.length <= budget ? full : lines[0]).slice(0, budget),
    usedContextIds: [],
  };
}

/** Structured callers, keyed by a property unique to their output schema. */
const STRUCTURED: Record<string, (payload: Payload, body: Body) => unknown> = {
  concepts: commission,
  facts: freshContext,
  caption,
  items: () => ({ items: [] }),
  canvasIds: () => ({ canvasIds: [] }),
  destination: () => ({ destination: 'none' }),
};

function structuredReply(body: Body) {
  const keys = Object.keys(body.text?.format?.schema?.properties ?? {});
  const kind = keys.find((key) => Object.hasOwn(STRUCTURED, key));
  if (!kind) return rejected(`a structured request with ${keys.join(', ')}`);
  const content = record(body.input[0]).content;
  const serialized = Array.isArray(content)
    ? record(content[0]).text
    : undefined;
  let payload: Payload = {};
  try {
    payload = record(JSON.parse(asText(serialized)));
  } catch {
    return rejected('a structured request without JSON input');
  }
  return completed([message(JSON.stringify(STRUCTURED[kind](payload, body)))]);
}

// ---------------------------------------------------------------- chat

const POSTER = /\b(?:poster|flyer|design|artwork|image|graphic)s?\b/i;
const PLAN = /\b(?:plan|task|todo|to-do|checklist|schedule)s?\b/i;
const NEW_IDEA =
  /\b(?:new|another|different|fresh)\s+(?:\w+\s+)?(?:idea|concept)s?\b/i;

const COUNTS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6 };
const OPTIONS = /\b(?:options?|versions?|choices?|alternatives?|concepts?|variations?)\b|\bchoose\s+(?:from|between)\b|\bto\s+pick\s+from\b/i;
const COUNTED =
  /\b(\d+|two|three|four|five|six)\s+(?:(?:more|other|different|new|fresh|poster)\s+)?(?:options?|versions?|posters?|choices?|alternatives?|concepts?|designs?|ideas?|variations?)\b/i;

/** How many fresh posters a request for options asks for: 2 for "a couple", 3 when no number
 * is given, at most 4. `null` when the message does not ask to choose between posters. */
export function posterChoiceCount(text: string): number | null {
  const counted = COUNTED.exec(text);
  const loose = /\ba\s+couple\b/i.test(text) ? 2 : /\b(?:a\s+few|several|some|multiple)\b/i.test(text) ? 3 : null;
  const asked = counted || OPTIONS.test(text) || (loose && POSTER.test(text));
  if (!asked) return null;
  const stated = counted ? Number(counted[1]) || COUNTS[counted[1]!.toLowerCase()]! : (loose ?? 3);
  return stated < 2 ? null : Math.min(4, stated);
}

const RENAME =
  /\b(?:rename|call|name)\s+(?:it|this|the\s+event|this\s+event)\s+(?:to\s+)?["“]?([^"”.!?\n]{2,80}?)["”]?\s*[.!]?$/i;

/** The saved overview the assistant receives before the conversation. */
function savedOverview(input: Item[]): Payload {
  for (const item of input) {
    const content = asText(item.content);
    const at = content.indexOf('{');
    if (item.role !== 'developer' || at < 0) continue;
    try {
      return record(JSON.parse(content.slice(at)));
    } catch {
      // Another developer note, not the overview.
    }
  }
  return {};
}

const PLAN_TASKS = [
  { title: 'Confirm the venue booking', phase: 'prepare' },
  { title: 'Draft the run of show', phase: 'prepare' },
  { title: 'Share the poster and RSVP link', phase: 'promote' },
  { title: 'Set up the check-in desk', phase: 'host' },
];

const TOOL_DONE: Record<string, string> = {
  generate_poster:
    'Your poster is on its way. It will appear on the event page when it is ready.',
  manage_event_operations: 'I added these tasks to your Plan checklist.',
};

function userText(item: Item) {
  if (typeof item.content === 'string') return item.content;
  return (Array.isArray(item.content) ? item.content : [])
    .map(record)
    .filter((part) => part.type === 'input_text')
    .map((part) => asText(part.text))
    .join('\n');
}

/** Event facts the organizer stated, saved before the poster like the real
 * assistant does, so Event details and the RSVP page are filled in. */
function eventFacts(brief: Brief) {
  const { title } = brief;
  const details = Object.fromEntries(
    Object.entries({
      title,
      date: brief.date?.text,
      time: brief.time?.text,
      venue: brief.venue,
    }).filter(([, value]) => value),
  );
  return title ? { name: title.slice(0, 100), details } : undefined;
}

/** The host's zone from the saved overview Create supplies, as the real assistant is told to use. */
function savedZone(input: unknown) {
  const zone = JSON.stringify(input).match(/timeZone\\*":\\*"([A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*)/)?.[1];
  try {
    return zone ? new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone : 'UTC';
  } catch {
    return 'UTC';
  }
}

function chatReply(body: Body) {
  const input = body.input;
  const lastUser = input.findLastIndex((item) => item.role === 'user');
  const text = userText(input[lastUser] ?? {});
  const turn = input.slice(lastUser + 1);
  const calls = turn.filter((item) => item.type === 'function_call');
  const called = new Set(calls.map((item) => asText(item.name)));
  const calledActions = new Set(
    calls.map((item) => {
      try {
        return asText(record(record(JSON.parse(asText(item.arguments))).operation).action);
      } catch {
        return '';
      }
    }),
  );
  const tools = new Set(
    (body.tools ?? [])
      .filter((tool) => tool.type === 'function')
      .map((tool) => tool.name),
  );
  const callId = `call_dev_offline_${input.filter((item) => item.type === 'function_call').length + 1}`;
  const call = (name: string, args: unknown) =>
    completed([
      {
        type: 'function_call',
        id: `fc_${callId}`,
        call_id: callId,
        name,
        arguments: JSON.stringify(args),
      },
    ]);
  const choices = posterChoiceCount(text);
  const poster = () =>
    call('generate_poster', {
      mode: choices || NEW_IDEA.test(text) ? 'new_idea' : 'new',
      instruction: text,
      sourceCanvasId: null,
      format: null,
      choices,
    });
  const wantsPoster =
    (POSTER.test(text) || !!choices) && tools.has('generate_poster');
  // Only the first describing message or an explicit rename names the event; a later message
  // about its poster is never read as a brief.
  const savedName = asText(savedOverview(input).name).trim();
  const untitled = /^(?:|untitled(?: event| design)?|new design)$/i.test(savedName);
  const renamed = RENAME.exec(text)?.[1]?.trim();
  // Create's first turn follows its instructions: name and venue, then a stated
  // date through update_schedule, a first checklist and one poster.
  const create = !!body.instructions?.includes('sent from Create');
  const brief = parseBrief(text);
  const facts = eventFacts(brief);
  const createStep = () => {
    if (facts && tools.has('update_event') && !called.has('update_event'))
      return call('update_event', {
        name: facts.name,
        details: {
          title: facts.details.title,
          ...(facts.details.venue ? { venue: facts.details.venue } : {}),
        },
      });
    const timeZone = savedZone(input);
    const schedule = briefSchedule(brief, timeZone);
    if (
      schedule &&
      tools.has('manage_event_operations') &&
      !calledActions.has('update_schedule')
    )
      return call('manage_event_operations', {
        operation: { action: 'update_schedule', ...schedule, timeZone },
      });
    if (
      tools.has('manage_event_operations') &&
      !calledActions.has('add_plan_items')
    )
      return call('manage_event_operations', {
        operation: {
          action: 'add_plan_items',
          tasks: PLAN_TASKS,
          agenda: [],
          expenses: [],
        },
      });
    if (tools.has('generate_poster') && !called.has('generate_poster'))
      return poster();
    return null;
  };
  const last = input.at(-1) ?? {};
  if (last.type === 'function_call_output') {
    const previous = input.find(
      (item) => item.type === 'function_call' && item.call_id === last.call_id,
    );
    let result: Payload = {};
    try {
      result = record(JSON.parse(asText(last.output)));
    } catch {
      // A malformed result still deserves a closing sentence.
    }
    const succeeded =
      result.status === 'completed' || result.status === 'accepted';
    const next = create ? createStep() : null;
    if (next) return next;
    if (!create && wantsPoster && !called.has('generate_poster'))
      return poster();
    const count = choices && asText(previous?.name) === 'generate_poster' ? choices : 0;
    return completed([
      message(
        succeeded
          ? count
            ? 'Which one do you like?'
            : (TOOL_DONE[asText(previous?.name)] ?? 'Done.')
          : `That step did not finish. ${asText(result.summary)}`.trim(),
      ),
    ]);
  }
  if (create) {
    const next = createStep();
    if (next) return next;
  }
  if (renamed && tools.has('update_event') && !called.has('update_event'))
    return call('update_event', { name: renamed, details: { title: renamed } });
  if (wantsPoster) {
    return untitled && facts && tools.has('update_event') && !called.has('update_event')
      ? call('update_event', facts)
      : poster();
  }
  if (PLAN.test(text) && tools.has('manage_event_operations'))
    return call('manage_event_operations', {
      operation: {
        action: 'add_plan_items',
        tasks: PLAN_TASKS,
        agenda: [],
        expenses: [],
      },
    });
  return completed([
    message(
      'This is the local test assistant. Try asking for a poster or a plan for your event.',
    ),
  ]);
}

/** Answers `POST https://api.openai.com/v1/responses` without a network call. */
export async function handleOpenAI(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return rejected('a request without a JSON body');
  }
  const body = bodySchema.safeParse(raw);
  if (!body.success) return rejected('this request shape');
  return body.data.text?.format?.type === 'json_schema'
    ? structuredReply(body.data)
    : chatReply(body.data);
}
