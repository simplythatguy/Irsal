import { withAuth } from '@/lib/auth';
import {
  socialConfigured,
  socialProvider,
  publishingConfigured,
  socialSandbox,
} from '@/lib/social';
import { runtimeEnv } from '@/lib/server';
import { imageProvider, imageProviderReady } from '@/lib/image-provider';
import { openAITextConfig, copyTextConfig } from '@/lib/text-provider';
import {
  POSTER_PROMPT_VERSION,
  posterPromptServiceTier,
} from '@/lib/poster-prompt';
import { jevConfig, JEV_VERSION } from '@/lib/typesafe';
async function handleGET() {
  const e = runtimeEnv();
  const copy = copyTextConfig(e);
  return Response.json({
    semantic: { ...jevConfig(e), version: JEV_VERSION },
    ai: imageProviderReady(e),
    copywriting: !!(copy.provider === 'openai'
      ? e.OPENAI_API_KEY?.trim()
      : e.GEMINI_API_KEY?.trim()),
    aiProviders: {
      copy: copy.provider,
      text:
        !e.TEXT_PROVIDER || e.TEXT_PROVIDER === 'auto'
          ? e.OPENAI_API_KEY?.trim()
            ? 'openai'
            : 'gemini'
          : e.TEXT_PROVIDER,
      image: imageProvider(e).provider,
    },
    artwork: imageProvider(e),
    generation: {
      promptModel: e.POSTER_PROMPT_MODEL?.trim() || null,
      promptServiceTier: e.POSTER_PROMPT_MODEL?.trim()
        ? posterPromptServiceTier(
            e.POSTER_PROMPT_SERVICE_TIER ?? e.OPENAI_SERVICE_TIER,
          )
        : null,
      promptVersion: e.POSTER_PROMPT_MODEL?.trim()
        ? POSTER_PROMPT_VERSION
        : null,
      referenceRelease: e.POSTER_TASTE_RELEASE?.trim() || null,
      referenceDirectionModel: e.POSTER_TASTE_DIRECTION_MODEL?.trim() || null,
    },
    copywriter: copy,
    openai: {
      general: openAITextConfig(e, 'general'),
      design: openAITextConfig(e, 'design'),
      review: openAITextConfig(e, 'review'),
      image: imageProvider(e).model,
      imageCleanup: imageProvider(e, 'cleanup').model,
      imageRoutineEdit: imageProvider(e, 'routine-edit').model,
      imagePrecisionEdit: imageProvider(e, 'edit').model,
    },
    social: socialConfigured(),
    socialProvider: socialProvider(),
    publishing: publishingConfigured(),
    socialSandbox: socialSandbox(),
    workspace: 'private-preview',
  });
}

export const GET = withAuth(handleGET);
