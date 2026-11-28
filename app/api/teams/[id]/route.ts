import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { deleteTeam, getTeam, updateTeam } from '@/lib/event-workspace-store';
type Context = { params: Promise<{ id: string }> };

export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(await getTeam((await context.params).id), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await updateTeam((await context.params).id, await readJson(request)),
    );
  } catch (error) {
    return failure(error);
  }
});
export const DELETE = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await deleteTeam((await context.params).id, await readJson(request)),
    );
  } catch (error) {
    return failure(error);
  }
});
