import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { readJson, runtimeEnv, failure, ApiError } from '@/lib/server';
import { requestUser } from '@/lib/request-user';
import { ownedStudioAgentEvent } from '@/lib/studio-agent-server';
import {
  studioAgentAvailability,
  StudioAgentError,
} from '@/lib/studio-agent';
import {
  createStudioVoiceSession,
  studioVoiceConfig,
  type StudioVoiceEnv,
} from '@/lib/studio-agent-realtime';
import {
  createGrokVoiceClientSecret,
  grokVoiceConfig,
} from '@/lib/studio-agent-grok-voice';

type VoiceEnv = StudioVoiceEnv & {
  XAI_API_KEY?: string;
  XAI_VOICE_MODEL?: string;
  XAI_REALTIME_VOICE?: string;
  XAI_AGENT_ID?: string;
};

function voiceStatus(env: VoiceEnv) {
  // Grok Voice 3 is preferred when its key is configured; GPT-Live remains
  // as fallback. The Luna text dispatcher (assistantAvailable) stays on OpenAI.
  if (env.XAI_API_KEY?.trim()) {
    try {
      const grok = grokVoiceConfig(env);
      return grok.managed
        ? { provider: 'grok' as const, agentId: grok.agentId }
        : { provider: 'grok' as const, model: grok.model, voice: grok.voice };
    } catch (error) {
      if (error instanceof StudioAgentError) return { error: error.message };
      return { error: 'Voice is not configured.' };
    }
  }
  try {
    const live = studioVoiceConfig(env);
    return { provider: 'live' as const, model: live.model, voice: live.audio.output.voice };
  } catch (error) {
    return {
      error:
        error instanceof StudioAgentError
          ? error.message
          : 'Voice is not configured.',
    };
  }
}

export const GET = withAuth(async () => {
  const env: VoiceEnv = runtimeEnv();
  const assistant = studioAgentAvailability(env);
  const assistantStatus = {
    assistantAvailable: assistant.available,
    ...(assistant.reason
      ? { assistantUnavailableReason: assistant.reason }
      : {}),
  };
  const status = voiceStatus(env);
  if ('error' in status)
    return Response.json({
      ...assistantStatus,
      available: false,
      reason: status.error,
    });
  return Response.json({
    ...assistantStatus,
    available: assistant.available,
    ...status,
    ...(assistant.reason ? { reason: assistant.reason } : {}),
  });
});
export const POST = withAuth(async (request: Request) => {
  try {
    const { eventId, sdp, provider } = z
      .object({
        eventId: z.union([z.uuid(), z.literal('draft')]),
        sdp: z.string().min(1).max(100000).optional(),
        provider: z.enum(['grok', 'live']).optional(),
      })
      .strict()
      .parse(await readJson(request));
    // An unsaved draft has no private event context to expose. First spoken text
    // must be saved by the native adapter before the agent can dispatch any tool.
    if (eventId !== 'draft') await ownedStudioAgentEvent(eventId);
    const env: VoiceEnv = runtimeEnv();
    const assistant = studioAgentAvailability(env);
    if (!assistant.available)
      throw new ApiError(
        assistant.reason ?? 'Voice assistant is not configured.',
        503,
      );
    await rateLimit(`studio-voice:${requestUser().id}`, 20, 3600);
    const selected = provider ?? (sdp ? 'live' : env.XAI_API_KEY?.trim() ? 'grok' : 'live');
    if (selected === 'grok')
      return Response.json(await createGrokVoiceClientSecret(env, request.signal));
    if (!sdp) throw new ApiError('Voice could not establish an audio connection.', 400);
    return Response.json(
      await createStudioVoiceSession(env, requestUser().id, sdp, request.signal),
    );
  } catch (error) {
    return failure(
      error instanceof StudioAgentError
        ? new ApiError(error.message, error.status)
        : error,
    );
  }
});
