import { z } from 'zod';
import { generateGeminiStructured, retryGeminiOperation } from './gemini.ts';
import { generateOpenAIStructured } from './openai-structured.ts';
import { copyTextConfig, openAITextBudget } from './text-provider.ts';
import { prepareCopyRequest, type CopyRequest } from './copy-request.ts';

type CopyEnv = Parameters<typeof copyTextConfig>[0] & {
  GEMINI_API_KEY?: string;
};

export async function generateCopyText<T extends z.ZodType>(
  schema: T,
  instruction: string,
  request: CopyRequest,
  env: CopyEnv,
  transport: typeof fetch = fetch,
): Promise<z.infer<T>> {
  const config = copyTextConfig(env);
  const prepared = prepareCopyRequest(request);
  const system = `${instruction}\nReturn only compact JSON matching the schema. No alternatives, commentary or explanation. The output allowance is a ceiling, not a target.`;
  if (config.provider === 'openai')
    return generateOpenAIStructured(
      schema,
      system,
      prepared.input,
      {
        apiKey: env.OPENAI_API_KEY,
        ...config,
        ...openAITextBudget(config.reasoningEffort, false),
        onDiagnostics: (diagnostics) =>
          console.info(
            '[ai:copy]',
            JSON.stringify({
              ...diagnostics,
              provider: 'openai',
              purpose: prepared.purpose,
              visualInputs: 0,
            }),
          ),
      },
      transport,
    );
  return retryGeminiOperation(() =>
    generateGeminiStructured(
      schema,
      system,
      prepared.input,
      {
        apiKey: env.GEMINI_API_KEY,
        model: config.model,
        thinkingLevel: config.thinkingLevel,
        timeoutMs: 90000,
        maxOutputTokens: prepared.maxOutputTokens,
        guardRepeatedOutput: true,
        onDiagnostics: (diagnostics) =>
          console.info(
            '[ai:copy]',
            JSON.stringify({
              ...diagnostics,
              provider: 'gemini',
              purpose: prepared.purpose,
              thinkingLevel: config.thinkingLevel,
              maxOutputTokens: prepared.maxOutputTokens,
              inputCharacters: JSON.stringify(prepared.input).length,
              visualInputs: 0,
            }),
          ),
      },
      transport,
    ),
  );
}
