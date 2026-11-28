import { z } from 'zod';
import {
  RepeatedGenerationError,
  streamingGeminiRequest,
} from './gemini-stream.ts';

export class GeminiError extends Error {
  status: number;
  retryable: boolean;
  validationIssues?: string[];
  quotaKind?: 'credits' | 'limit';

  constructor(message: string, status = 502, retryable = false) {
    super(message);
    this.name = 'GeminiError';
    this.status = status;
    this.retryable = retryable;
  }
}

export type GeminiImage = { mimeType: string; data: string; label?: string };
export type GeminiDiagnostics = {
  model: string;
  httpStatus: number;
  elapsedMs: number;
  finishReason?: string;
  inputTokens?: number;
  outputTokens?: number;
  thoughtTokens?: number;
  totalTokens?: number;
};
export type GeminiConfig = {
  apiKey?: string;
  model?: string;
  images?: GeminiImage[];
  temperature?: number;
  maxOutputTokens?: number;
  thinkingLevel?: 'low' | 'medium' | 'high';
  timeoutMs?: number;
  onDiagnostics?: (diagnostics: GeminiDiagnostics) => void;
  guardRepeatedOutput?: boolean;
};

function diagnostics(
  body: unknown,
  model: string,
  httpStatus: number,
  started: number,
): GeminiDiagnostics {
  const result: GeminiDiagnostics = {
    model,
    httpStatus,
    elapsedMs: Math.round(performance.now() - started),
  };
  const parsed = z
    .object({
      candidates: z
        .array(z.object({ finishReason: z.string().max(80).optional() }))
        .optional(),
      usageMetadata: z
        .object({
          promptTokenCount: z.number().nonnegative().optional(),
          candidatesTokenCount: z.number().nonnegative().optional(),
          thoughtsTokenCount: z.number().nonnegative().optional(),
          totalTokenCount: z.number().nonnegative().optional(),
        })
        .optional(),
    })
    .safeParse(body);
  if (!parsed.success) return result;
  const usage = parsed.data.usageMetadata;
  return {
    ...result,
    finishReason: parsed.data.candidates?.[0]?.finishReason,
    inputTokens: usage?.promptTokenCount,
    outputTokens: usage?.candidatesTokenCount,
    thoughtTokens: usage?.thoughtsTokenCount,
    totalTokens: usage?.totalTokenCount,
  };
}

export function geminiResponseSchema(schema: z.ZodType) {
  return z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      // Live rounds 48–52: repeated numeric bounds exceed the provider grammar
      // budget. Retain guidance here and enforce the ORIGINAL Zod schema below.
      if (jsonSchema.type === 'number' || jsonSchema.type === 'integer') {
        const guidance = [jsonSchema.description];
        if (jsonSchema.minimum !== undefined)
          guidance.push(`Minimum ${jsonSchema.minimum}.`);
        if (jsonSchema.maximum !== undefined)
          guidance.push(`Maximum ${jsonSchema.maximum}.`);
        if (jsonSchema.exclusiveMinimum !== undefined)
          guidance.push(`Greater than ${jsonSchema.exclusiveMinimum}.`);
        if (jsonSchema.exclusiveMaximum !== undefined)
          guidance.push(`Less than ${jsonSchema.exclusiveMaximum}.`);
        if (guidance.some(Boolean))
          jsonSchema.description = guidance.filter(Boolean).join(' ');
        delete jsonSchema.minimum;
        delete jsonSchema.maximum;
        delete jsonSchema.exclusiveMinimum;
        delete jsonSchema.exclusiveMaximum;
      }
      // Repeating the full font catalog for every required copy ID can exceed
      // Gemini's schema state budget. Keep it as guidance in transport, while
      // the original Zod enum still validates every returned font locally.
      if (jsonSchema.type === 'string' && (jsonSchema.enum?.length ?? 0) > 32) {
        jsonSchema.description = [
          jsonSchema.description,
          `Use exactly one of: ${jsonSchema.enum!.join(', ')}.`,
        ]
          .filter(Boolean)
          .join(' ');
        delete jsonSchema.enum;
      }
      if (jsonSchema.type !== 'array') return;
      // Gemini rejects our repeated, bounded layer arrays with HTTP 400.
      // Keep these limits as guidance here and enforce the original Zod
      // schema on the response before anything reaches the editor.
      const guidance = [jsonSchema.description];
      if (jsonSchema.minItems !== undefined)
        guidance.push(`At least ${jsonSchema.minItems} items.`);
      if (jsonSchema.maxItems !== undefined)
        guidance.push(`At most ${jsonSchema.maxItems} items.`);
      if (guidance.some(Boolean))
        jsonSchema.description = guidance.filter(Boolean).join(' ');
      delete jsonSchema.minItems;
      delete jsonSchema.maxItems;
    },
  });
}

function requestError(status: number, body: unknown) {
  // Inspect provider errors only to classify them. Never forward a raw body,
  // which could contain a key, request content, or other sensitive details.
  const detail = z
    .object({ error: z.object({ message: z.string().optional() }) })
    .safeParse(body);
  const message = detail.success ? (detail.data.error.message ?? '') : '';
  if (status === 401 || (status === 400 && /API[_ ]KEY|api key/i.test(message)))
    return new GeminiError(
      'Gemini rejected the API key. Update GEMINI_API_KEY in .env and restart Irsal.',
      503,
    );
  if (status === 403)
    return new GeminiError(
      'Gemini denied access. Check your API key permissions in Google AI Studio.',
      503,
    );
  if (status === 404)
    return new GeminiError(
      'The configured Gemini model is unavailable. Check GEMINI_MODEL in .env and restart Irsal.',
      503,
    );
  if (status === 429) {
    if (
      /prepayment credits? (?:are |is )?depleted|prepaid (?:balance|credits?).*(?:exhausted|depleted)/i.test(
        message,
      )
    ) {
      const error = new GeminiError(
        'Gemini’s prepaid credits are depleted. Add credits to the Google AI Studio project connected to Irsal’s API key, then try again. Your current design is unchanged.',
        429,
      );
      error.quotaKind = 'credits';
      return error;
    }
    const quota = z
      .object({
        error: z.object({
          details: z
            .array(
              z.object({
                retryDelay: z.string().optional(),
                violations: z
                  .array(
                    z.object({
                      quotaMetric: z.string().optional(),
                      quotaId: z.string().optional(),
                      quotaValue: z.string().optional(),
                    }),
                  )
                  .optional(),
              }),
            )
            .optional(),
        }),
      })
      .safeParse(body);
    if (quota.success)
      console.error(
        'Gemini quota limits',
        JSON.stringify(quota.data.error.details),
      );
    const error = new GeminiError(
      'Gemini’s request limit or quota has been reached. Check usage in Google AI Studio, then try again.',
      429,
    );
    error.quotaKind = 'limit';
    return error;
  }
  if (status >= 500)
    return new GeminiError(
      'Gemini is temporarily unavailable. Please try again shortly.',
      503,
      true,
    );
  if (
    status === 400 &&
    /schema|generation_config|generationConfig/i.test(message)
  )
    return new GeminiError(
      /complex|states|nested|nesting/i.test(message)
        ? 'Gemini could not accept the complexity of this composition schema. Your current design is unchanged.'
        : 'Gemini rejected a structured-output schema constraint. Your current design is unchanged.',
    );
  return new GeminiError(
    'Gemini rejected Irsal’s request format. Your current design is unchanged.',
  );
}

export async function retryGeminiOperation<T>(
  operation: () => Promise<T>,
  pause = () => new Promise((resolve) => setTimeout(resolve, 1200)),
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof GeminiError) || !error.retryable) throw error;
    await pause();
    return operation();
  }
}

const responseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(
                z.object({
                  text: z.string().optional(),
                  thought: z.boolean().optional(),
                }),
              )
              .optional(),
          })
          .optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
});

export async function generateGeminiStructured<T extends z.ZodType>(
  schema: T,
  instruction: string,
  input: unknown,
  config: GeminiConfig,
  request: typeof fetch = fetch,
): Promise<z.infer<T>> {
  const apiKey = config.apiKey?.trim();
  if (!apiKey)
    throw new GeminiError(
      'AI design is not connected. Add GEMINI_API_KEY to .env and restart Irsal.',
      503,
    );
  const model = config.model?.trim() || 'gemini-3.8-flash';
  const started = performance.now();
  let response: Response;
  let body: unknown;
  try {
    response = await (
      config.guardRepeatedOutput ? streamingGeminiRequest(request) : request
    )(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: AbortSignal.timeout(config.timeoutMs ?? 90000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instruction }] },
          contents: [
            {
              role: 'user',
              parts: [
                { text: JSON.stringify(input) },
                ...(config.images ?? []).flatMap(
                  ({ mimeType, data, label }, index) => [
                    { text: label ?? `Image index ${index} (zero-based).` },
                    { inlineData: { mimeType, data } },
                  ],
                ),
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: geminiResponseSchema(schema),
            temperature: config.temperature ?? 0.65,
            maxOutputTokens: config.maxOutputTokens ?? 16000,
            ...(config.thinkingLevel
              ? { thinkingConfig: { thinkingLevel: config.thinkingLevel } }
              : {}),
          },
        }),
      },
    );
    body = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
  } catch (error) {
    if (error instanceof RepeatedGenerationError)
      throw new GeminiError(
        'Gemini repeated its output instead of completing the design. Retrying the interrupted stage.',
        502,
        true,
      );
    if (
      error instanceof Error &&
      ['TimeoutError', 'AbortError'].includes(error.name)
    )
      throw new GeminiError(
        'Gemini took too long to respond. Please try again.',
        504,
      );
    throw new GeminiError(
      'Irsal could not reach Gemini. Check your connection and try again.',
    );
  }
  config.onDiagnostics?.(diagnostics(body, model, response.status, started));
  if (!response.ok) {
    console.error('Gemini request failed', { httpStatus: response.status });
    throw requestError(response.status, body);
  }
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success)
    throw new GeminiError(
      'Gemini returned an unreadable response. Please try again.',
    );
  const candidate = parsed.data.candidates?.[0];
  if (candidate?.finishReason !== 'STOP')
    throw new GeminiError(
      'The design response was incomplete. Please try again.',
    );
  const text = candidate.content?.parts
    ?.filter((part) => !part.thought)
    .map((part) => part.text ?? '')
    .join('');
  if (!text)
    throw new GeminiError('The design service returned no composition.');
  try {
    return schema.parse(JSON.parse(text));
  } catch (error) {
    const failure = new GeminiError(
      'The generated composition did not pass validation. Your previous design is unchanged.',
    );
    if (error instanceof z.ZodError) {
      failure.validationIssues = error.issues.slice(0, 12).map((issue) =>
        JSON.stringify({
          path: issue.path,
          code: issue.code,
          ...('minimum' in issue ? { minimum: issue.minimum } : {}),
          ...('maximum' in issue ? { maximum: issue.maximum } : {}),
          ...('expected' in issue ? { expected: issue.expected } : {}),
        }),
      );
    } else if (error instanceof SyntaxError) {
      failure.validationIssues = [
        'Return complete valid JSON matching the supplied schema.',
      ];
    }
    throw failure;
  }
}

export async function generateGeminiImage(
  prompt: string,
  config: GeminiConfig & {
    aspectRatio?: string;
    imageSize?: '1K' | '2K' | '4K';
  },
  request: typeof fetch = fetch,
): Promise<GeminiImage> {
  if (!config.apiKey?.trim())
    throw new GeminiError('AI artwork is not connected.', 503);
  const model = config.model || 'gemini-3-pro-image';
  const started = performance.now();
  let response: Response;
  try {
    response = await request(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': config.apiKey.trim(),
        },
        signal: AbortSignal.timeout(150000),
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                ...(config.images ?? []).flatMap(
                  ({ mimeType, data, label }) => [
                    ...(label ? [{ text: label }] : []),
                    { inlineData: { mimeType, data } },
                  ],
                ),
              ],
            },
          ],
          generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
            imageConfig: {
              aspectRatio: config.aspectRatio ?? '1:1',
              imageSize: config.imageSize ?? '2K',
            },
          },
        }),
      },
    );
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      ['TimeoutError', 'AbortError'].includes(error.name);
    throw new GeminiError(
      timedOut
        ? 'Artwork generation took too long. Please try again.'
        : 'Irsal could not reach the artwork service. Please try again.',
      timedOut ? 504 : 502,
      !timedOut,
    );
  }
  const body: unknown = await response.json().catch(() => null);
  config.onDiagnostics?.(diagnostics(body, model, response.status, started));
  if (!response.ok) throw requestError(response.status, body);
  const parsed = z
    .object({
      candidates: z
        .array(
          z.object({
            content: z.object({
              parts: z.array(
                z.object({
                  thought: z.boolean().optional(),
                  inlineData: z
                    .object({ mimeType: z.string(), data: z.string() })
                    .optional(),
                }),
              ),
            }),
          }),
        )
        .optional(),
    })
    .safeParse(body);
  const picture = parsed.success
    ? parsed.data.candidates?.[0]?.content.parts.find(
        (part) => !part.thought && part.inlineData,
      )?.inlineData
    : undefined;
  if (
    !picture ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(picture.mimeType)
  )
    throw new GeminiError(
      'The artwork service returned no usable image. Please try again.',
    );
  if (picture.data.length > 14000000 || !/^[A-Za-z0-9+/=]+$/.test(picture.data))
    throw new GeminiError('The artwork response could not be read.');
  return picture;
}
