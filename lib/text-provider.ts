export type OpenAIReasoningEffort = 'low' | 'medium' | 'high' | 'max';

/** Fast is a serving tier; each workload keeps its own reasoning effort. */
export function openAIServiceTier(value?: string) {
  const tier = value?.trim() || 'fast';
  if (!['fast', 'priority'].includes(tier))
    throw new Error('GPT text requests must use fast or its priority alias.');
  return 'fast' as const;
}

type Env = {
  OPENAI_MODEL?: string;
  OPENAI_DESIGN_MODEL?: string;
  OPENAI_REVIEW_MODEL?: string;
  OPENAI_REASONING_EFFORT?: string;
  OPENAI_SERVICE_TIER?: string;
  TEXT_PROVIDER?: string;
  COPY_PROVIDER?: string;
  DIRECTION_PROVIDER?: string;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_COPY_MODEL?: string;
  GEMINI_COPY_THINKING_LEVEL?: string;
  GEMINI_DIRECTION_MODEL?: string;
  GEMINI_DIRECTION_THINKING_LEVEL?: string;
};

export function copyTextConfig(env: Env) {
  const preference =
    env.COPY_PROVIDER?.trim() || env.TEXT_PROVIDER?.trim() || 'auto';
  const provider =
    preference === 'auto'
      ? env.OPENAI_API_KEY?.trim()
        ? 'openai'
        : 'gemini'
      : preference;
  if (provider === 'openai')
    return { provider, ...openAITextConfig(env, 'general') } as const;
  if (provider !== 'gemini')
    throw new Error('COPY_PROVIDER must be auto, openai or gemini.');
  const thinkingLevel = env.GEMINI_COPY_THINKING_LEVEL?.trim() || 'low';
  if (!['low', 'medium', 'high'].includes(thinkingLevel))
    throw new Error('GEMINI_COPY_THINKING_LEVEL must be low, medium or high.');
  return {
    provider,
    model:
      env.GEMINI_COPY_MODEL?.trim() ||
      env.GEMINI_MODEL?.trim() ||
      'gemini-3.8-flash',
    thinkingLevel: thinkingLevel as 'low' | 'medium' | 'high',
  } as const;
}
/** Initial concepts can use Flash while visible selection and layout keep their specialist. */
export function directionTextConfig(env: Env) {
  const preference = env.DIRECTION_PROVIDER?.trim() || 'auto';
  const provider =
    preference === 'auto'
      ? env.GEMINI_API_KEY?.trim()
        ? 'gemini'
        : 'openai'
      : preference;
  if (provider === 'openai')
    return { provider, ...openAITextConfig(env, 'design') } as const;
  if (provider !== 'gemini')
    throw new Error('DIRECTION_PROVIDER must be auto, openai or gemini.');
  const thinkingLevel = env.GEMINI_DIRECTION_THINKING_LEVEL?.trim() || 'low';
  if (!['low', 'medium'].includes(thinkingLevel))
    throw new Error('GEMINI_DIRECTION_THINKING_LEVEL must be low or medium.');
  return {
    provider,
    model:
      env.GEMINI_DIRECTION_MODEL?.trim() ||
      env.GEMINI_MODEL?.trim() ||
      'gemini-3.8-flash',
    thinkingLevel: thinkingLevel as 'low' | 'medium',
  } as const;
}

export function openAITextConfig(
  env: Env,
  purpose: 'general' | 'design' | 'review',
  hint?: OpenAIReasoningEffort,
) {
  const effort = env.OPENAI_REASONING_EFFORT?.trim();
  if (effort && !['low', 'medium', 'high', 'max'].includes(effort))
    throw new Error(
      'OPENAI_REASONING_EFFORT must be low, medium, high or max.',
    );
  return {
    serviceTier: openAIServiceTier(env.OPENAI_SERVICE_TIER),
    model:
      purpose === 'review'
        ? (env.OPENAI_REVIEW_MODEL ?? 'gpt-6-astra')
        : purpose === 'design'
          ? (env.OPENAI_DESIGN_MODEL ?? 'gpt-6-astra')
          : (env.OPENAI_MODEL ?? 'gpt-5.6-luna'),
    // The copywriter's effort must not change the art director or visual reviewer.
    reasoningEffort: ((purpose === 'general' ? effort : undefined) ||
      hint ||
      (purpose === 'general'
        ? 'max'
        : purpose === 'design'
          ? 'medium'
          : 'low')) as OpenAIReasoningEffort,
  };
}
export function openAITextBudget(
  effort: OpenAIReasoningEffort,
  review: boolean,
) {
  // Responses counts reasoning and the final JSON against the same allowance.
  // The old 8k/16k limits can exhaust a max-reasoning request before it returns JSON.
  return effort === 'max'
    ? { maxOutputTokens: 32768, timeoutMs: 360000 }
    : { maxOutputTokens: review ? 8000 : 16000, timeoutMs: 180000 };
}
