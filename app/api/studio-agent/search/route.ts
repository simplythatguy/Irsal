import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { ApiError, failure, readJson, runtimeEnv } from '@/lib/server';
import { ownedStudioAgentEvent } from '@/lib/studio-agent-server';
import { StudioAgentError } from '@/lib/studio-agent';
import { studioWebSearchInputSchema } from '@/lib/studio-research';
import { searchStudioWeb } from '@/lib/studio-web-search';

export const POST = withAuth(async (request: Request) => {
  try {
    const input = studioWebSearchInputSchema.parse(await readJson(request));
    const event = await ownedStudioAgentEvent(input.eventId);
    if (event.revision !== input.revision || !event.messages?.some(message => message.id === input.userMessageId && message.role === 'user'))
      throw new ApiError('The event conversation changed. Send a new message before searching.', 409);
    await rateLimit(`studio-web-search:${requestUser().id}`, 40, 3600);
    return Response.json(await searchStudioWeb({ query: input.query, env: runtimeEnv(), signal: request.signal }));
  } catch (error) {
    return failure(error instanceof StudioAgentError ? new ApiError(error.message, error.status) : error);
  }
});
