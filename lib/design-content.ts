import type { EventDetails, PosterDocument } from './document.ts';
import { unsupportedCurrencyAmounts } from './currency-amounts.ts';

const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const qualification =
  /\b(fictional|hypothetical|unconfirmed|proposed|mock|placeholder)\b/i;

/** Source qualifications are constraints, even when the writer shortens the brief. */
export function contentPolicy(brief: string) {
  const lines = brief
    .split(/\r?\n/)
    .map((line) => line.replace(/[*_`]/g, '').trim())
    .filter(Boolean);
  const qualifiedSponsors = lines.flatMap((line, index) => {
    if (
      !qualification.test(line) ||
      !/sponsor|presented by|hosted by/i.test(
        [lines[index - 1] ?? '', line].join(' '),
      )
    )
      return [];
    const subject = line
      .split(/\s*[([]/)[0]
      .replace(/^(?:sponsored|presented|hosted)\s+by\s*:?\s*/i, '')
      .trim();
    if (!subject || /^(?:sponsor(?:ship)?|mock|fictional)$/i.test(subject))
      return [];
    return [{ subject, source: line }];
  });
  const detailed =
    /(?:اعرض|أظهر|اكتب|ضع|أدرج|احتفظ)\s+(?:ب)?(?:كل|جميع|كافة)\s+(?:التفاصيل|المعلومات|النصوص|النص|البرنامج|الجدول)|(?:البرنامج|الجدول|النص)\s+كاملا?ً?\s+(?:على|في)\s+(?:الملصق|التصميم)/u.test(
      brief,
    ) ||
    /(?:include|show|keep|put|display)\s+(?:absolutely\s+)?(?:all|every|the full|the entire)\s+(?:of\s+)?(?:the\s+)?(?:details|information|copy|text|schedule|prizes)|(?:full|complete|detailed)\s+(?:schedule|programme|program|lineup|agenda)\s+(?:on|in)\s+(?:the\s+)?(?:poster|design)/i.test(
      brief,
    );
  return {
    density: detailed ? ('detailed' as const) : ('focused' as const),
    maxPosterWords: detailed ? 230 : 85,
    qualifiedSponsors,
    instruction: detailed
      ? 'The user explicitly requested detailed poster content. Allocate the space to it before imagery; do not solve density with microtype.'
      : 'This is an announcement. Use only the words the invitation needs, with an 85-word ceiling and no minimum. Retain the event title, recognizable event category, key reason to attend, date, useful location, and one supplied next action. Keep full prize breakdowns, check-in/demo schedules, long addresses and secondary contact channels in event.description for captions unless explicitly requested on the poster. Never discard them from the source brief.',
  };
}

export function contentIssues(
  brief: string,
  copy: { text: string }[],
  event?: EventDetails,
  checkDensity = true,
) {
  const policy = contentPolicy(brief);
  const issues: string[] = [];
  const unsupportedAmounts = unsupportedCurrencyAmounts(
    brief,
    [...copy.map((item) => item.text), ...Object.values(event ?? {})].join(
      '\n',
    ),
  );
  if (unsupportedAmounts.length)
    issues.push(
      `These monetary amounts were not supplied: ${unsupportedAmounts.join(', ')}. Do not invent or calculate prize totals, discounts or prices. Keep the source amounts, or omit an optional amount from the poster while preserving the source facts in event.description.`,
    );
  const words = copy
    .map((item) => item.text.trim())
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
  if (checkDensity && words > policy.maxPosterWords)
    issues.push(
      `The poster has ${words} words; the ${policy.density} brief allows ${policy.maxPosterWords}. Edit the information hierarchy before composing. Keep omitted detail in event.description.`,
    );
  for (const claim of policy.qualifiedSponsors) {
    if (event && normalize(event.organizer).includes(normalize(claim.subject)))
      issues.push(
        `${claim.subject} is a qualified sponsorship in the source, not a confirmed organizer. Leave organizer empty unless an actual organizer is supplied.`,
      );
    for (const item of copy) {
      if (
        normalize(item.text).includes(normalize(claim.subject)) &&
        !qualification.test(item.text)
      )
        issues.push(
          `Preserve the qualification alongside ${claim.subject}, or omit this sponsor from the poster. Source: ${claim.source}`,
        );
    }
  }
  return issues;
}

export function documentContentIssues(brief: string, doc: PosterDocument) {
  return contentIssues(
    brief,
    doc.layers
      .filter((layer) => layer.type === 'text' && !layer.hidden)
      .map((layer) => ({ text: layer.text ?? '' })),
  );
}

export type CompositionChoice = {
  index: number;
  reason: string;
  verdict: 'ready' | 'repair' | 'redesign';
  issues: string[];
};

export class DesignConceptError extends Error {
  feedback: string;
  direction: string;
  constructor(feedback: string, direction: string) {
    super(
      'This visual direction needs more work. Your event details are saved.',
    );
    this.name = 'DesignConceptError';
    this.feedback = feedback;
    this.direction = direction;
  }
}

export function requireUsableConcept(
  choice: CompositionChoice,
  document: PosterDocument,
) {
  if (choice.verdict === 'redesign')
    throw new DesignConceptError(
      [choice.reason, ...choice.issues].join('\n').slice(0, 2400),
      document.artDirection?.concept ?? '',
    );
}
