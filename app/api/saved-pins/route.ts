import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { createSavedPin, listSavedPins } from '@/lib/event-workspace-store';

export const GET = withAuth(async (request: Request) => {
  try {
    const params = new URL(request.url).searchParams;
    const organizationId = z.uuid().parse(params.get('organizationId'));
    const filter = params.get('teamId');
    const teamId =
      filter === null
        ? undefined
        : filter === ''
          ? null
          : z.uuid().parse(filter);
    return Response.json(
      { pins: await listSavedPins(organizationId, teamId) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request: Request) => {
  try {
    return Response.json(await createSavedPin(await readJson(request)), {
      status: 201,
    });
  } catch (error) {
    return failure(error);
  }
});
