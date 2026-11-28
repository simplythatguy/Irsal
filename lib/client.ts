import {
  GENERATION_STREAM_TYPE,
  readGenerationResponse,
  type GenerationPreview,
} from './generation-stream.ts';

export async function api<T>(
  url: string,
  init: RequestInit = {},
  progress?: (message: string) => void,
  preview?: (preview: GenerationPreview) => void,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (/^\/api\/generate(?:\/|$)/.test(url) || url === '/api/captions')
    headers.set('Accept', GENERATION_STREAM_TYPE);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type'))
    headers.set('Content-Type', 'application/json');
  // Explicit receiver: a detached fetch throws Illegal invocation in strict browsers.
  const response = await globalThis.fetch(url, { ...init, headers });
  const result = response.headers
    .get('content-type')
    ?.includes(GENERATION_STREAM_TYPE)
    ? await readGenerationResponse(response, progress, preview)
    : {
        status: response.status,
        body: await response.json().catch(() => null),
      };
  const body: unknown = result.body;
  if (result.status < 200 || result.status >= 300) {
    const error = new Error(
      body && typeof body === 'object' && 'error' in body
        ? String(body.error)
        : result.status === 413
          ? 'This upload is too large. Choose an image smaller than 10 MB.'
          : 'That action could not be completed. Please try again.',
    );
    // Keep bounded performance diagnostics available to evaluation and retry logic.
    const details =
      body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const timings =
      details.timings && typeof details.timings === 'object'
        ? Object.fromEntries(
            Object.entries(details.timings).filter(
              ([key, value]) =>
                /^[a-z_]+$/.test(key) &&
                typeof value === 'number' &&
                Number.isFinite(value) &&
                value >= 0,
            ),
          )
        : undefined;
    throw Object.assign(error, {
      status: result.status,
      timings,
      failedStage:
        typeof details.failedStage === 'string'
          ? details.failedStage.slice(0, 80)
          : undefined,
    });
  }
  if (body === null)
    throw new Error('Irsal returned an unreadable response. Please try again.');
  return body as T;
}
