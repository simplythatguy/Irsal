import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { requestUser } from '@/lib/request-user';
import {
  readStudioAgentJournal,
  stopStudioAgentRun,
} from '@/lib/studio-agent-run-store';
const stopSchema = z
  .object({
    eventId: z.uuid(),
    runId: z.string().min(1).max(100),
    agentId: z.uuid().optional(),
  })
  .strict();
export const GET = withAuth(async (request: Request) => {
  try {
    const query = new URL(request.url).searchParams;
    const eventId = z.uuid().parse(query.get('eventId'));
    return Response.json(
      await readStudioAgentJournal(eventId, query.get('before')),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request: Request) => {
  try {
    const input = stopSchema.parse(await readJson(request));
    await rateLimit('studio-agent-stop:' + requestUser().id, 120, 3600);
    await stopStudioAgentRun(input.eventId, input.runId, input.agentId);
    return Response.json({ stopped: true });
  } catch (error) {
    return failure(error);
  }
});
