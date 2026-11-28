import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { database, failure, readJson } from '@/lib/server';

/** Release this owner's OAuth reservation after the provider returns. */
export const POST = withAuth(async (request) => {
  try {
    const { requestId } = z
      .object({ requestId: z.uuid() })
      .strict()
      .parse(await readJson(request));
    await database()
      .prepare(
        'DELETE FROM social_connection_intents WHERE owner_id=? AND request_id=?',
      )
      .bind(requestUser().id, requestId)
      .run();
    return Response.json({ refreshed: true });
  } catch (error) {
    return failure(error);
  }
});
