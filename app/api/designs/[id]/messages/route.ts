import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import {
  appendVoiceConversation,
  readEventConversation,
} from '@/lib/event-conversation-store';

type Context = { params: Promise<{ id: string }> };
async function handleGET(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    return Response.json(
      await readEventConversation(id, new URL(request.url).searchParams),
      {
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  } catch (error) {
    return failure(error);
  }
}
export const GET = withAuth(handleGET);

async function handlePOST(request: Request, context: Context) {
  try {
    const { id } = await context.params;
    return Response.json(
      await appendVoiceConversation(id, await readJson(request)),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
}
export const POST = withAuth(handlePOST);
