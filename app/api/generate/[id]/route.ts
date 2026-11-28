import { withAuth } from '@/lib/auth';
import {
  claimGenerationJob,
  consumeGenerationJob,
  readGenerationJob,
} from '@/lib/generation-jobs';
import { failure, readJson } from '@/lib/server';

type Context = { params: Promise<{ id: string }> };

async function handleGET(request: Request, context: Context) {
  try {
    return Response.json(
      await readGenerationJob(
        (await context.params).id,
        new URL(request.url).searchParams.get('view') === 'progress',
      ),
    );
  } catch (error) {
    return failure(error);
  }
}

async function handlePATCH(_request: Request, context: Context) {
  try {
    return Response.json(await claimGenerationJob((await context.params).id));
  } catch (error) {
    return failure(error);
  }
}

async function handleDELETE(request: Request, context: Context) {
  try {
    const input = (await readJson(request)) as { token?: unknown };
    return Response.json(
      await consumeGenerationJob((await context.params).id, input.token),
    );
  } catch (error) {
    return failure(error);
  }
}

export const GET = withAuth(handleGET);
export const PATCH = withAuth(handlePATCH);
export const DELETE = withAuth(handleDELETE);
