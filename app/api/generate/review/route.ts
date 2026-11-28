import { withAuth } from '@/lib/auth';
export const POST = withAuth(async () =>
  Response.json(
    {
      error:
        'Layer reconstruction is no longer available. Reload the studio to edit the image in chat.',
    },
    { status: 410 },
  ),
);
