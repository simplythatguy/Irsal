import { z } from 'zod';

export class OpenAIImageError extends Error {
  status: number;
  requestId?: string;
  constructor(message: string, status: number, requestId?: string) {
    super(message);
    this.name = 'OpenAIImageError';
    this.status = status;
    this.requestId = requestId;
  }
}

const usageSchema = z.object({
  input_tokens: z.number().nonnegative().optional(),
  output_tokens: z.number().nonnegative().optional(),
  total_tokens: z.number().nonnegative().optional(),
  input_tokens_details: z
    .object({
      text_tokens: z.number().nonnegative().optional(),
      image_tokens: z.number().nonnegative().optional(),
      cached_tokens: z.number().nonnegative().optional(),
    })
    .optional(),
});
export type OpenAIImageConfig = {
  apiKey?: string;
  model: string;
  size: string;
  quality: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'auto';
  reference?: { data: string; mimeType: string };
  references?: { data: string; mimeType: string }[];
  timeoutMs?: number;
};

/** Server-side image assets only. Native poster words remain in the scene graph. */
export async function generateOpenAIImage(
  prompt: string,
  config: OpenAIImageConfig,
  request: typeof fetch = fetch,
) {
  const key = config.apiKey?.trim();
  if (!key || key === 'your_key_here')
    throw new OpenAIImageError(
      'Add OPENAI_API_KEY to Irsal’s local .env.',
      503,
    );
  if (!/^gpt-image-2\.5-sunburst(-\d{4}-\d{2}-\d{2})?$/.test(config.model))
    throw new OpenAIImageError(
      'Unsupported image model for this comparison.',
      400,
    );
  const match = /^(\d+)x(\d+)$/.exec(config.size);
  const [width, height] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
  const pixels = width * height;
  if (
    !width ||
    !height ||
    width % 16 ||
    height % 16 ||
    Math.max(width, height) > 3840 ||
    pixels < 655360 ||
    pixels > 8294400 ||
    width / height < 1 / 3 ||
    width / height > 3
  )
    throw new OpenAIImageError('Invalid GPT Image 2.5 output dimensions.', 400);

  const parameters = {
    model: config.model,
    prompt,
    n: 1,
    size: config.size,
    quality: config.quality,
    output_format: 'jpeg',
    output_compression: 95,
  };
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (config.reference && config.references)
    throw new OpenAIImageError(
      'Provide one reference collection for the artwork.',
      400,
    );
  const references =
    config.references ?? (config.reference ? [config.reference] : []);
  if (references.length > 16)
    throw new OpenAIImageError('Use at most 16 reference images.', 400);
  let body: BodyInit;
  if (references.length) {
    const form = new FormData();
    for (const [name, value] of Object.entries(parameters))
      form.set(name, String(value));
    for (const [index, reference] of references.entries()) {
      const bytes = Uint8Array.from(atob(reference.data), (char) =>
        char.charCodeAt(0),
      );
      form.append(
        references.length === 1 ? 'image' : 'image[]',
        new Blob([bytes], { type: reference.mimeType }),
        reference.mimeType === 'image/png'
          ? `reference-${index}.png`
          : `reference-${index}.jpg`,
      );
    }
    body = form;
  } else {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(parameters);
  }
  const started = performance.now();
  let response: Response;
  let result: unknown;
  try {
    response = await request(
      `https://api.openai.com/v1/images/${references.length ? 'edits' : 'generations'}`,
      {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(config.timeoutMs ?? 180000),
      },
    );
    result = await response.json();
  } catch (error) {
    const timeout =
      error instanceof Error &&
      ['TimeoutError', 'AbortError'].includes(error.name);
    // Never pass raw network errors or provider bodies into logs or the UI.
    throw new OpenAIImageError(
      timeout
        ? 'OpenAI image generation timed out.'
        : 'Could not reach OpenAI image generation.',
      timeout ? 504 : 502,
    );
  }
  const requestId = response.headers.get('x-request-id') ?? undefined;
  if (!response.ok) {
    const message =
      response.status === 401
        ? 'OpenAI rejected the API key.'
        : response.status === 429
          ? 'OpenAI image quota or request limit was reached.'
          : response.status === 403
            ? 'This OpenAI project cannot access the requested image model.'
            : 'OpenAI could not complete this image request.';
    throw new OpenAIImageError(message, response.status, requestId);
  }
  const parsed = z
    .object({
      data: z.array(z.object({ b64_json: z.string().min(8) })).min(1),
      usage: usageSchema.optional(),
    })
    .safeParse(result);
  if (!parsed.success)
    throw new OpenAIImageError(
      'OpenAI did not return a usable image.',
      502,
      requestId,
    );
  return {
    mimeType: 'image/jpeg',
    data: parsed.data.data[0].b64_json,
    diagnostics: {
      model: config.model,
      httpStatus: response.status,
      elapsedMs: Math.round(performance.now() - started),
      requestId,
      size: config.size,
      quality: config.quality,
      usage: parsed.data.usage,
    },
  };
}
