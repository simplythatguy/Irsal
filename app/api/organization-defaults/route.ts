import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { failure, readJson } from '@/lib/server';
import {
  getOrganizationDefaults,
  saveOrganizationDefaults,
} from '@/lib/event-workspace-store';

export const GET = withAuth(async (request: Request) => {
  try {
    const organizationId = z
      .uuid()
      .parse(new URL(request.url).searchParams.get('organizationId'));
    return Response.json(await getOrganizationDefaults(organizationId), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return failure(error);
  }
});
export const PUT = withAuth(async (request: Request) => {
  try {
    return Response.json(
      await saveOrganizationDefaults(await readJson(request)),
    );
  } catch (error) {
    return failure(error);
  }
});
