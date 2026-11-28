import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import {
  readOrganizerProfile,
  saveOrganizerProfile,
} from '@/lib/event-discovery-store';
type Context = { params: Promise<{ id: string }> };
export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(await readOrganizerProfile((await context.params).id));
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await saveOrganizerProfile(
        (await context.params).id,
        await readJson(request),
      ),
    );
  } catch (error) {
    return failure(error);
  }
});
