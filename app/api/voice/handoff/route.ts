import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { failure, runtimeEnv } from '@/lib/server';
import { ownedStudioAgentEvent } from '@/lib/studio-agent-server';
import { humanContactSchema } from '@/lib/studio-research';

export const GET = withAuth(async (request: Request) => {
  try {
    const eventId = z.uuid().parse(new URL(request.url).searchParams.get('eventId'));
    await ownedStudioAgentEvent(eventId);
    const env: { STUDIO_HUMAN_PHONE?: string; STUDIO_HUMAN_NAME?: string } = runtimeEnv();
    const contact = humanContactSchema.safeParse({ available: true, name: env.STUDIO_HUMAN_NAME?.trim() || 'Team support', phone: env.STUDIO_HUMAN_PHONE?.trim() });
    return Response.json(contact.success ? contact.data : { available: false, reason: 'The team support phone number is not configured in this environment.' });
  } catch (error) {
    return failure(error);
  }
});
