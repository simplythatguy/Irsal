import { z } from 'zod';
import {
  openAIServiceTier,
  type OpenAIReasoningEffort,
} from './text-provider.ts';

type JsonSchema = Record<string, unknown>;

/** Strict transport: nullable optionals become required, then are restored locally. */
export function openAIStrictSchema(node: JsonSchema): JsonSchema {
  const next: JsonSchema = {};
  // Bounded floating-point geometry caused repeated whitespace at the first
  // coordinate in real Astra layout calls. Keep bounds as transport guidance;
  // the original Zod schema still enforces every bound on the returned values.
  const numericBounds =
    node.type === 'number'
      ? [
          'minimum',
          'maximum',
          'exclusiveMinimum',
          'exclusiveMaximum',
          'multipleOf',
        ]
      : [];
  for (const [key, value] of Object.entries(node)) {
    if (key === '$schema' || key === 'default') continue;
    // Responses does not accept JSON Schema's URI format. Zod still validates it locally.
    if (key === 'format' && (value === 'uri' || value === 'uri-reference'))
      continue;
    if (numericBounds.includes(key)) continue;
    if (key === 'properties' && value && typeof value === 'object') {
      const required = new Set((node.required as string[] | undefined) ?? []);
      next.properties = Object.fromEntries(
        Object.entries(value).map(([name, property]) => {
          const schema = openAIStrictSchema(property as JsonSchema);
          return [
            name,
            required.has(name) ? schema : { anyOf: [schema, { type: 'null' }] },
          ];
        }),
      );
      next.required = Object.keys(value);
      next.additionalProperties = false;
    } else if (key === 'required' || key === 'additionalProperties') continue;
    else if (Array.isArray(value))
      next[key === 'oneOf' ? 'anyOf' : key] = value.map((item) =>
        item && typeof item === 'object' ? openAIStrictSchema(item) : item,
      );
    else if (value && typeof value === 'object')
      next[key] = openAIStrictSchema(value as JsonSchema);
    else next[key] = value;
  }
  const bounds = numericBounds
    .filter((key) => node[key] !== undefined)
    .map((key) => `${key} ${String(node[key])}`);
  if (bounds.length)
    next.description = [next.description, ...bounds].filter(Boolean).join('. ');
  return next;
}

function compatible(value: unknown, schema: JsonSchema): boolean {
  if ('const' in schema) return schema.const === value;
  if (Array.isArray(schema.enum)) return schema.enum.includes(value);
  if (schema.type === 'null') return value === null;
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return false;
    const required = new Set((schema.required as string[] | undefined) ?? []);
    return Object.entries(
      (schema.properties ?? {}) as Record<string, JsonSchema>,
    ).every(
      ([key, spec]) =>
        !('const' in spec || 'enum' in spec) ||
        !(key in value) ||
        (!required.has(key) &&
          (value as Record<string, unknown>)[key] === null) ||
        compatible((value as Record<string, unknown>)[key], spec),
    );
  }
  if (schema.type === 'array') return Array.isArray(value);
  return true;
}

export function restoreOptionalFields(
  value: unknown,
  schema: JsonSchema,
): unknown {
  const branches = (schema.anyOf ?? schema.oneOf) as JsonSchema[] | undefined;
  if (branches) {
    const branch = branches.find((item) => compatible(value, item));
    return branch ? restoreOptionalFields(value, branch) : value;
  }
  if (Array.isArray(value))
    return value.map((item) =>
      restoreOptionalFields(item, (schema.items ?? {}) as JsonSchema),
    );
  if (!value || typeof value !== 'object') return value;
  const properties = (schema.properties ?? {}) as Record<string, JsonSchema>;
  const required = new Set((schema.required as string[] | undefined) ?? []);
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) =>
      item === null && key in properties && !required.has(key)
        ? []
        : [[key, restoreOptionalFields(item, properties[key] ?? {})]],
    ),
  );
}

export class OpenAIStructuredError extends Error {
  validationIssues?: string[];
  diagnostics?: StructuredDiagnostics;
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'OpenAIStructuredError';
    this.status = status;
  }
}

const usageSchema = z.object({
  input_tokens: z.number().optional(),
  output_tokens: z.number().optional(),
  total_tokens: z.number().optional(),
  input_tokens_details: z
    .object({ cached_tokens: z.number().optional() })
    .optional(),
  output_tokens_details: z
    .object({ reasoning_tokens: z.number().optional() })
    .optional(),
});
export type StructuredDiagnostics = {
  model: string;
  elapsedMs: number;
  httpStatus: number;
  requestId?: string;
  usage?: z.infer<typeof usageSchema>;
  responseStatus?: string;
  incompleteReason?: string;
  reasoningEffort?: OpenAIReasoningEffort;
  requestedServiceTier?: 'fast';
  serviceTier?: string;
  maxOutputTokens?: number;
  errorCode?:
    | 'insufficient_quota'
    | 'rate_limit_exceeded'
    | 'billing_hard_limit_reached';
};

export async function generateOpenAIStructured<T extends z.ZodType>(
  schema: T,
  instruction: string,
  input: unknown,
  config: {
    apiKey?: string;
    model: string;
    reasoningEffort?: OpenAIReasoningEffort;
    serviceTier?: string;
    images?: { mimeType: string; data: string; label?: string }[];
    timeoutMs?: number;
    maxOutputTokens?: number;
    onDiagnostics?: (value: StructuredDiagnostics) => void;
    webSearch?: { maxToolCalls: number };
    onSources?: (urls: string[]) => void;
  },
  request: typeof fetch = fetch,
): Promise<z.infer<T>> {
  if (!config.apiKey?.trim())
    throw new OpenAIStructuredError(
      'OpenAI is not connected. Add OPENAI_API_KEY to Irsal’s local .env.',
      503,
    );
  let serviceTier: 'fast';
  try {
    serviceTier = openAIServiceTier(config.serviceTier);
  } catch {
    throw new OpenAIStructuredError(
      'GPT text requests must use fast or its priority alias.',
      503,
    );
  }
  const original = z.toJSONSchema(schema) as JsonSchema;
  const started = performance.now();
  let response: Response | undefined, body: unknown;
  try {
    response = await request('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      signal: AbortSignal.timeout(config.timeoutMs ?? 150000),
      body: JSON.stringify({
        model: config.model,
        service_tier: serviceTier,
        store: false,
        instructions:
          instruction +
          '\nReturn compact JSON with actual values for every required field. Do not pretty-print or output tabs or whitespace padding.',
        input: [
          {
            role: 'user',
            content: [
              { type: 'input_text', text: JSON.stringify(input) },
              ...(config.images ?? []).flatMap((image, index) => [
                {
                  type: 'input_text',
                  text: image.label ?? `Image index ${index} (zero-based).`,
                },
                {
                  type: 'input_image',
                  image_url: `data:${image.mimeType};base64,${image.data}`,
                  detail: 'high',
                },
              ]),
            ],
          },
        ],
        reasoning: { effort: config.reasoningEffort ?? 'low' },
        max_output_tokens: config.maxOutputTokens ?? 16000,
        ...(config.webSearch
          ? {
              tools: [{ type: 'web_search', search_context_size: 'low' }],
              tool_choice: 'required',
              max_tool_calls: config.webSearch.maxToolCalls,
              include: ['web_search_call.action.sources'],
            }
          : {}),
        text: {
          format: {
            type: 'json_schema',
            name: 'irsal_design',
            strict: true,
            schema: openAIStrictSchema(original),
          },
        },
      }),
    });
    body = await response.json();
  } catch (error) {
    const timeout =
      error instanceof Error &&
      ['TimeoutError', 'AbortError'].includes(error.name);
    const failure = new OpenAIStructuredError(
      timeout
        ? 'OpenAI took too long to complete the design. Your poster has not been changed.'
        : 'Irsal could not read the OpenAI response. Your poster has not been changed.',
      timeout ? 504 : response && !response.ok ? response.status : 502,
    );
    failure.diagnostics = {
      model: config.model,
      elapsedMs: Math.round(performance.now() - started),
      httpStatus: response?.status ?? failure.status,
      requestId: response?.headers.get('x-request-id') ?? undefined,
      reasoningEffort: config.reasoningEffort ?? 'low',
      requestedServiceTier: serviceTier,
      maxOutputTokens: config.maxOutputTokens ?? 16000,
    };
    config.onDiagnostics?.(failure.diagnostics);
    throw failure;
  }
  // Keep only known codes, never raw provider messages or response content.
  const providerError = z
    .object({
      error: z.object({
        code: z.enum([
          'insufficient_quota',
          'rate_limit_exceeded',
          'billing_hard_limit_reached',
        ]),
      }),
    })
    .safeParse(body);
  const usage = usageSchema.safeParse((body as { usage?: unknown })?.usage);
  const state = z
    .object({
      status: z.string().max(40).optional(),
      service_tier: z.string().max(40).optional(),
      incomplete_details: z
        .object({ reason: z.string().max(80) })
        .nullable()
        .optional(),
    })
    .safeParse(body);
  const diagnostics: StructuredDiagnostics = {
    model: config.model,
    elapsedMs: Math.round(performance.now() - started),
    httpStatus: response.status,
    requestId: response.headers.get('x-request-id') ?? undefined,
    usage: usage.success ? usage.data : undefined,
    responseStatus: state.success ? state.data.status : undefined,
    incompleteReason: state.success
      ? state.data.incomplete_details?.reason
      : undefined,
    reasoningEffort: config.reasoningEffort ?? 'low',
    requestedServiceTier: serviceTier,
    ...(state.success && state.data.service_tier
      ? { serviceTier: state.data.service_tier }
      : {}),
    maxOutputTokens: config.maxOutputTokens ?? 16000,
    errorCode: providerError.success
      ? providerError.data.error.code
      : undefined,
  };
  config.onDiagnostics?.(diagnostics);
  if (config.onSources) {
    // Only source metadata, never model reasoning, is passed to the caller.
    const sources = z
      .object({
        output: z.array(
          z.object({
            type: z.string(),
            action: z
              .object({
                sources: z.array(z.object({ url: z.string() })).optional(),
              })
              .optional(),
            content: z
              .array(
                z.object({
                  annotations: z
                    .array(
                      z.object({
                        type: z.string(),
                        url: z.string().optional(),
                      }),
                    )
                    .optional(),
                }),
              )
              .optional(),
          }),
        ),
      })
      .safeParse(body);
    config.onSources(
      sources.success
        ? [
            ...new Set(
              sources.data.output.flatMap((item) => [
                ...(item.type === 'web_search_call'
                  ? (item.action?.sources ?? []).map((source) => source.url)
                  : []),
                ...(item.type === 'message'
                  ? (item.content ?? []).flatMap((part) =>
                      (part.annotations ?? []).flatMap((note) =>
                        note.type === 'url_citation' && note.url
                          ? [note.url]
                          : [],
                      ),
                    )
                  : []),
              ]),
            ),
          ]
        : [],
    );
  }
  if (!response.ok) {
    const failure = new OpenAIStructuredError(
      response.status === 429
        ? diagnostics.errorCode === 'rate_limit_exceeded'
          ? 'OpenAI is receiving requests too quickly. Please try again shortly; your poster has not been changed.'
          : diagnostics.errorCode === 'insufficient_quota' ||
              diagnostics.errorCode === 'billing_hard_limit_reached'
            ? 'OpenAI reports insufficient quota for this project. Check its billing and usage limits; your poster has not been changed.'
            : 'OpenAI’s usage limit was reached. Your poster has not been changed.'
        : response.status === 400
          ? 'OpenAI rejected the design request format. Your poster has not been changed.'
          : 'OpenAI could not complete the design request. Your poster has not been changed.',
      response.status,
    );
    failure.diagnostics = diagnostics;
    throw failure;
  }
  const output = z
    .object({
      status: z.string(),
      output: z.array(
        z.object({
          type: z.string(),
          content: z
            .array(z.object({ type: z.string(), text: z.string().optional() }))
            .optional(),
        }),
      ),
    })
    .safeParse(body);
  if (!output.success || output.data.status !== 'completed') {
    const error = new OpenAIStructuredError(
      'The AI response was cut short. Please try again.',
    );
    error.diagnostics = diagnostics;
    throw error;
  }
  const text = output.data.output
    .flatMap((item) =>
      item.type === 'message'
        ? (item.content ?? [])
            .filter((part) => part.type === 'output_text')
            .map((part) => part.text ?? '')
        : [],
    )
    .join('');
  try {
    return schema.parse(restoreOptionalFields(JSON.parse(text), original));
  } catch (error) {
    const failure = new OpenAIStructuredError(
      'The OpenAI composition did not pass validation. Your poster has not been changed.',
    );
    failure.validationIssues =
      error instanceof z.ZodError
        ? error.issues
            .slice(0, 12)
            .map((issue) => `${issue.path.join('.')}: ${issue.code}`)
        : ['Return complete valid JSON matching the design schema.'];
    failure.diagnostics = diagnostics;
    throw failure;
  }
}
