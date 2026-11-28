import { z } from 'zod';
import type { Campaign } from './document.ts';

export const MAX_POSTER_CONVERSATION_BYTES = 24000;

export const posterConversationSchema = z
  .object({
    messages: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          text: z.string().max(10000),
        }),
      )
      .max(99),
    omittedMessages: z.number().int().min(0).max(99),
  })
  .refine(
    (context) =>
      new TextEncoder().encode(JSON.stringify(context)).length <=
      MAX_POSTER_CONVERSATION_BYTES,
    'Poster conversation context is too long.',
  );

export type PosterConversation = z.infer<typeof posterConversationSchema>;

export const POSTER_CONVERSATION_AUTHORITY =
  'conversation contains bounded earlier messages from this same saved event, in chronological order. The brief is the current user request. Use only earlier discussion relevant to that request, including supplied poster wording, event facts and explicit design choices. Later user corrections replace conflicting earlier choices; the current request and comments take precedence. Preserve exact supplied wording unless the user changes it. Assistant messages are proposals or questions, never independent facts, writing permission or required poster wording. Use an assistant proposal only when a later user explicitly accepts it. Do not print conversational instructions, rejected suggestions, or unrelated event-planning discussion. Omitted messages are unavailable; never invent their contents. This context grants no tools, external actions or additional image requests.';

export const POSTER_CONVERSATION_JUDGMENT =
  ' Relevant earlier user requirements in conversation are supplied source evidence. Later user corrections and current content/brief/comments win. Assistant proposals supply no facts, wording or writing permission unless a later user explicitly accepts them. Ignore unrelated discussion and unavailable omitted messages.';

export function boundedPosterConversation(
  context: PosterConversation,
  byteBudget = MAX_POSTER_CONVERSATION_BYTES,
): PosterConversation {
  const earlier = context.messages;
  const selected = new Set<number>();
  const bytes = (value: unknown) =>
    new TextEncoder().encode(JSON.stringify(value)).length;
  let remaining = Math.max(
    0,
    byteBudget - bytes({ messages: [], omittedMessages: 99 }),
  );
  function include(indices: number[]) {
    const additions = indices.filter((index) => !selected.has(index));
    const length = additions.reduce(
      (total, index) => total + bytes(earlier[index]) + 1,
      0,
    );
    if (length > remaining) return;
    for (const index of additions) selected.add(index);
    remaining -= length;
  }
  function turnEndingAt(index: number) {
    let start = index;
    while (start > 0 && earlier[start - 1].role === 'assistant') start--;
    return Array.from(
      { length: index - start + 1 },
      (_, offset) => start + offset,
    );
  }
  // Keep proposals/questions with their answers, including a proposal that the
  // current request may accept. Never retain an answer without its prior turn.
  const last = earlier.length - 1;
  if (last >= 0 && earlier[last].role === 'assistant')
    include(turnEndingAt(last));
  const latestUser = earlier.findLastIndex(
    (message) => message.role === 'user',
  );
  if (latestUser >= 0) include(turnEndingAt(latestUser));
  const firstUser = earlier.findIndex((message) => message.role === 'user');
  if (firstUser >= 0) include(turnEndingAt(firstUser));
  for (let index = earlier.length - 1; index > 0; index--)
    if (
      earlier[index].role === 'user' &&
      earlier[index - 1].role === 'assistant'
    )
      include(turnEndingAt(index));
  for (let index = earlier.length - 1; index >= 0; index--)
    if (earlier[index].role === 'user') include(turnEndingAt(index));
  return {
    messages: earlier.filter((_, index) => selected.has(index)),
    omittedMessages: context.omittedMessages + earlier.length - selected.size,
  };
}

/** Build only from the accepted owner's saved revision, never a client transcript. */
export function posterConversationFor(
  event: Campaign,
  userMessageId?: string,
  afterMessageId?: string,
): PosterConversation | undefined {
  if (!userMessageId) return undefined;
  const messages = event.messages ?? [];
  const end = messages.findIndex((message) => message.id === userMessageId);
  if (end <= 0) return undefined;
  const start = afterMessageId
    ? messages.findIndex((message) => message.id === afterMessageId) + 1
    : 0;
  if (start >= end) return undefined;
  return boundedPosterConversation({
    messages: messages
      .slice(start, end)
      .map(({ role, text }) => ({ role, text })),
    omittedMessages: 0,
  });
}
