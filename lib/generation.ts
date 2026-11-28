import { z } from 'zod';
import { runtimeEnv, ApiError } from './server';
import {
  openAITextConfig,
  openAITextBudget,
  directionTextConfig,
} from './text-provider';
import { generateCopyText } from './copy-provider';
import type { CopyRequest } from './copy-request';
import {
  generateGeminiStructured,
  retryGeminiOperation,
  GeminiError,
  type GeminiImage,
} from './gemini';
import {
  generateOpenAIStructured,
  OpenAIStructuredError,
} from './openai-structured';
export async function generateStructured<T extends z.ZodType>(
  schema: T,
  instruction: string,
  input: unknown,
  images: GeminiImage[] = [],
  model?: string,
  review = false,
  reasoningEffort?: 'low' | 'medium',
  providerOverride?: 'openai' | 'gemini',
): Promise<z.infer<T>> {
  const e = runtimeEnv();
  const preference = providerOverride ?? e.TEXT_PROVIDER?.trim();
  const provider =
    !preference || preference === 'auto'
      ? e.OPENAI_API_KEY?.trim()
        ? 'openai'
        : 'gemini'
      : preference;
  if (!['openai', 'gemini'].includes(provider))
    throw new ApiError('TEXT_PROVIDER must be auto, openai or gemini.', 503);
  if (provider === 'openai') {
    const config = openAITextConfig(
      e,
      review ? 'review' : model ? 'design' : 'general',
      reasoningEffort,
    );
    try {
      return await generateOpenAIStructured(schema, instruction, input, {
        apiKey: e.OPENAI_API_KEY,
        ...config,
        ...openAITextBudget(config.reasoningEffort, review),
        images,
        onDiagnostics: (diagnostics) =>
          console.info('[ai:text]', JSON.stringify(diagnostics)),
      });
    } catch (error) {
      if (error instanceof OpenAIStructuredError)
        throw Object.assign(new ApiError(error.message, error.status), {
          validationIssues: error.validationIssues,
          textDiagnostics: error.diagnostics,
        });
      throw error;
    }
  }
  try {
    return await retryGeminiOperation(() =>
      generateGeminiStructured(schema, instruction, input, {
        apiKey: e.GEMINI_API_KEY,
        model: model ?? e.GEMINI_MODEL,
        images,
        guardRepeatedOutput: true,
        onDiagnostics: (diagnostics) =>
          console.info(
            '[ai:text]',
            JSON.stringify({ ...diagnostics, provider: 'gemini' }),
          ),
        ...(review ? { temperature: 0.2, maxOutputTokens: 6000 } : {}),
        ...(model
          ? {
              thinkingLevel:
                reasoningEffort ??
                (review ? ('low' as const) : ('medium' as const)),
              timeoutMs: 150000,
            }
          : {}),
      }),
    );
  } catch (error) {
    if (
      model &&
      model !== (e.GEMINI_MODEL ?? 'gemini-3.8-flash') &&
      error instanceof GeminiError &&
      error.status === 429 &&
      error.quotaKind !== 'credits'
    ) {
      // Keep an exhausted specialist model from blocking the whole workflow.
      // The fallback still passes the same scene validation and rendered review.
      console.warn(
        'Design model limit reached; using the configured general Gemini model.',
      );
      try {
        return await generateGeminiStructured(schema, instruction, input, {
          apiKey: e.GEMINI_API_KEY,
          model: e.GEMINI_MODEL ?? 'gemini-3.8-flash',
          images,
          guardRepeatedOutput: true,
          thinkingLevel: 'medium',
          maxOutputTokens: review ? 6000 : 16000,
          timeoutMs: 150000,
        });
      } catch (fallbackError) {
        if (fallbackError instanceof GeminiError)
          throw Object.assign(
            new ApiError(fallbackError.message, fallbackError.status),
            {
              validationIssues: fallbackError.validationIssues,
            },
          );
        throw fallbackError;
      }
    }
    if (error instanceof GeminiError)
      throw Object.assign(new ApiError(error.message, error.status), {
        validationIssues: error.validationIssues,
      });
    throw error;
  }
}
export async function generateCopyStructured<T extends z.ZodType>(
  schema: T,
  instruction: string,
  input: CopyRequest,
) {
  try {
    return await generateCopyText(schema, instruction, input, runtimeEnv());
  } catch (error) {
    if (error instanceof GeminiError || error instanceof OpenAIStructuredError)
      throw Object.assign(new ApiError(error.message, error.status), {
        validationIssues: error.validationIssues,
      });
    throw error;
  }
}
export function generateDesignStructured<T extends z.ZodType>(
  schema: T,
  instruction: string,
  input: unknown,
  images: GeminiImage[] = [],
) {
  return generateStructured(
    schema,
    instruction,
    input,
    images,
    runtimeEnv().GEMINI_DESIGN_MODEL ?? 'gemini-3.1-pro-preview',
  );
}
export function generateDirectionStructured<T extends z.ZodType>(
  schema: T,
  instruction: string,
  input: unknown,
  images: GeminiImage[] = [],
) {
  const config = directionTextConfig(runtimeEnv());
  return generateStructured(
    schema,
    instruction,
    input,
    images,
    config.model,
    false,
    config.provider === 'gemini' ? config.thinkingLevel : undefined,
    config.provider,
  );
}

export function generateReviewStructured<T extends z.ZodType>(
  schema: T,
  instruction: string,
  input: unknown,
  images: GeminiImage[] = [],
) {
  return generateStructured(
    schema,
    instruction,
    input,
    images,
    runtimeEnv().GEMINI_MODEL ?? 'gemini-3.8-flash',
    true,
  );
}

export function generateReconstructionStructured<T extends z.ZodType>(
  schema: T,
  instruction: string,
  input: unknown,
  images: GeminiImage[] = [],
) {
  return generateStructured(
    schema,
    instruction,
    input,
    images,
    runtimeEnv().GEMINI_DESIGN_MODEL ?? 'gemini-3.1-pro-preview',
    false,
    'low',
  );
}
