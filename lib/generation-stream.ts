export const GENERATION_STREAM_TYPE = 'application/x-ndjson';
type Progress = (message: string) => void;
/** Display-only evidence. A study never replaces the editable document. */
export type GenerationPreview = { url: string; kind: 'reference' | 'artwork' };
type Preview = (preview: GenerationPreview) => void;
type Result = { status: number; body: unknown };

/** Send headers and periodic bytes while a paid operation is still running. */
export function generationResponse(
  request: Request,
  operation: (progress: Progress, preview: Preview) => Promise<Response>,
) {
  if (!request.headers.get('accept')?.includes(GENERATION_STREAM_TYPE))
    return operation(
      () => {},
      () => {},
    );
  const encoder = new TextEncoder();
  let active = true;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: unknown) => {
        if (active)
          controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
      };
      send({ type: 'heartbeat' });
      heartbeat = setInterval(() => send({ type: 'heartbeat' }), 15000);
      void (async () => {
        try {
          const response = await operation(
            (message) =>
              send({ type: 'progress', message: message.slice(0, 240) }),
            (preview) => send({ type: 'preview', ...preview }),
          );
          send({
            type: 'result',
            status: response.status,
            body: await response.json(),
          });
        } catch {
          send({
            type: 'result',
            status: 500,
            body: {
              error: 'Irsal couldn’t finish that request. Please try again.',
            },
          });
        } finally {
          clearInterval(heartbeat);
          if (active) controller.close();
          active = false;
        }
      })();
    },
    cancel() {
      active = false;
      clearInterval(heartbeat);
    },
  });
  // HTTP 200 opens the stream. The final result carries the action's real status.
  return new Response(stream, {
    headers: {
      'content-type': GENERATION_STREAM_TYPE,
      'cache-control': 'no-cache, no-transform',
    },
  });
}

export async function readGenerationResponse(
  response: Response,
  progress?: Progress,
  preview?: Preview,
): Promise<Result> {
  if (!response.body)
    throw new Error(
      'The connection ended before your poster was ready. Please try again.',
    );
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      if (pending.length > 5000000)
        throw new Error(
          'The design response was too large to read. Please try again.',
        );
      let newline: number;
      while ((newline = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event?.type === 'progress' && typeof event.message === 'string')
          progress?.(event.message.slice(0, 240));
        if (
          event?.type === 'preview' &&
          typeof event.url === 'string' &&
          /^\/api\/assets\/[a-zA-Z0-9_-]{1,100}$/.test(event.url) &&
          (event.kind === 'reference' || event.kind === 'artwork')
        )
          preview?.({ url: event.url, kind: event.kind });
        if (
          event?.type === 'result' &&
          Number.isInteger(event.status) &&
          event.status >= 200 &&
          event.status <= 599 &&
          'body' in event
        )
          return { status: event.status, body: event.body };
      }
      if (done)
        throw new Error(
          'The connection ended before your poster was ready. Please try again.',
        );
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
