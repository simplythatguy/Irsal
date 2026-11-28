import { withAuth, rateLimit } from '@/lib/auth';
import { readJson, failure, runtimeEnv, ApiError } from '@/lib/server';
import { requestUser } from '@/lib/request-user';
import { studioAgentRequestSchema } from '@/lib/studio-tools';
import {
  runStudioAgent,
  studioAgentAvailability,
  StudioAgentError,
  type StudioAgentEnv,
} from '@/lib/studio-agent';
import { ownedStudioAgentEvent } from '@/lib/studio-agent-server';
import {
  appendStudioAgentJournal,
  claimStudioAgentChild,
  claimStudioAgentChildStep,
  assertStudioAgentChildOpen,
} from '@/lib/studio-agent-run-store';

export const GET = withAuth(async () =>
  Response.json(studioAgentAvailability(runtimeEnv() as StudioAgentEnv)),
);

export const POST = withAuth(async (request: Request) => {
  try {
    const input = studioAgentRequestSchema.parse(await readJson(request));
    await rateLimit(`studio-agent:${requestUser().id}`, 120, 3600);
    // The dispatcher restricts archived events to reading/current-event restore
    // and finishing a signed archive. Voice keeps the default active-only gate.
    const event = await ownedStudioAgentEvent(input.eventId, true);
    const result = await runStudioAgent(input, {
      ownerId: requestUser().id,
      event,
      env: runtimeEnv() as StudioAgentEnv,
      signal: request.signal,
      journal: appendStudioAgentJournal,
      claimChild: claimStudioAgentChild,
      claimChildStep: claimStudioAgentChildStep,
      assertChildOpen: assertStudioAgentChildOpen,
    });
    return Response.json(result);
  } catch (error) {
    return failure(
      error instanceof StudioAgentError
        ? new ApiError(error.message, error.status)
        : error,
    );
  }
});
