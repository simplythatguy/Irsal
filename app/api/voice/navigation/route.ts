import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { ApiError, failure, readJson, runtimeEnv } from '@/lib/server';
import { studioVoiceNavigationInputSchema } from '@/lib/studio-navigation';
import { decideStudioVoiceNavigation } from '@/lib/studio-voice-navigation';

export const POST = withAuth(async (request: Request) => {
  try {
    const input = studioVoiceNavigationInputSchema.parse(await readJson(request));
    await rateLimit(`studio-voice-navigation:${requestUser().id}`, 200, 3600);
    const env = runtimeEnv();
    return Response.json(await decideStudioVoiceNavigation({ input, apiKey: env.OPENAI_API_KEY ?? '', env, signal: request.signal }));
  } catch (error) {
    return failure(error instanceof Error && error.name !== 'ZodError' && !(error instanceof ApiError) ? new ApiError('Voice navigation could not be resolved. Continue in Chat.', 502) : error);
  }
});
