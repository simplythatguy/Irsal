import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import {
  deleteSavedPin,
  getSavedPin,
  updateSavedPin,
} from '@/lib/event-workspace-store';
type Context = { params: Promise<{ id: string }> };

export const GET = withAuth(async (_request: Request, context: Context) => {
  try {
    return Response.json(await getSavedPin((await context.params).id), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await updateSavedPin((await context.params).id, await readJson(request)),
    );
  } catch (error) {
    return failure(error);
  }
});
export const DELETE = withAuth(async (request: Request, context: Context) => {
  try {
    return Response.json(
      await deleteSavedPin((await context.params).id, await readJson(request)),
    );
  } catch (error) {
    return failure(error);
  }
});
