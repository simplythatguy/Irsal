import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import { createTeam, listTeams } from '@/lib/event-workspace-store';

export const GET = withAuth(async (request: Request) => {
  try {
    const organizationId = z
      .uuid()
      .parse(new URL(request.url).searchParams.get('organizationId'));
    return Response.json(
      { teams: await listTeams(organizationId) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return failure(error);
  }
});
export const POST = withAuth(async (request: Request) => {
  try {
    return Response.json(await createTeam(await readJson(request)), {
      status: 201,
    });
  } catch (error) {
    return failure(error);
  }
});
