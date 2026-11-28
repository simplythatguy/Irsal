/** Guard final structured output, never inspect or retain model thought parts. */
export class RepeatedGenerationError extends Error {
  constructor() {
    super(
      'The model repeated the same output instead of completing the design.',
    );
    this.name = 'RepeatedGenerationError';
  }
}

export function hasRepeatedOutput(text: string) {
  // A legitimate grid or list can repeat a short token. Reject only a long,
  // consecutive cycle: at least 1,200 characters and six identical blocks.
  const tail = text.slice(-8192);
  if (tail.length < 1200) return false;
  for (let period = 8; period <= 1024; period++) {
    const count = Math.max(6, Math.ceil(1200 / period));
    if (period * count > tail.length) continue;
    const block = tail.slice(-period);
    const start = tail.length - period * count;
    let matches = true;
    for (let offset = start; offset < tail.length - period; offset += period) {
      if (tail.slice(offset, offset + period) !== block) {
        matches = false;
        break;
      }
    }
    if (matches) return true;
  }
  return false;
}

type Candidate = {
  index?: number;
  finishReason?: string;
  content?: { parts?: { text?: string; thought?: boolean }[] };
};
type Chunk = {
  candidates?: Candidate[];
  usageMetadata?: Record<string, number>;
  promptFeedback?: unknown;
};

/** Convert a Gemini SSE stream to the existing validated response envelope. */
export async function readGeminiStream(response: Response) {
  if (!response.ok || !response.body) return response;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let finalText = '';
  let finishReason: string | undefined;
  let usageMetadata: Chunk['usageMetadata'];
  let promptFeedback: unknown;
  const consume = (event: string) => {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (!data || data === '[DONE]') return;
    const chunk = JSON.parse(data) as Chunk;
    const candidate = chunk.candidates?.find(
      (value) => (value.index ?? 0) === 0,
    );
    finalText +=
      candidate?.content?.parts
        ?.filter((part) => !part.thought)
        .map((part) => part.text ?? '')
        .join('') ?? '';
    finishReason = candidate?.finishReason ?? finishReason;
    usageMetadata = chunk.usageMetadata ?? usageMetadata;
    promptFeedback = chunk.promptFeedback ?? promptFeedback;
    if (hasRepeatedOutput(finalText)) throw new RepeatedGenerationError();
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      let boundary: RegExpExecArray | null;
      while ((boundary = /\r?\n\r?\n/.exec(pending))) {
        const event = pending.slice(0, boundary.index);
        pending = pending.slice(boundary.index + boundary[0].length);
        consume(event);
      }
      if (done) {
        if (pending.trim()) consume(pending);
        break;
      }
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  return Response.json({
    candidates: [{ content: { parts: [{ text: finalText }] }, finishReason }],
    usageMetadata,
    promptFeedback,
  });
}

/** Retain request, schema and model; stream only to stop pathological loops. */
export function streamingGeminiRequest(
  request: typeof fetch = fetch,
): typeof fetch {
  return async (url, init) => {
    const original = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    if (!original.endsWith(':generateContent')) return request(url, init);
    const streamed = original.replace(
      /:generateContent$/,
      ':streamGenerateContent?alt=sse',
    );
    const response = await request(streamed, init);
    return readGeminiStream(response);
  };
}
