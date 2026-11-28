import { requestUser } from '@/lib/request-user';
import { withAuth } from '@/lib/auth';
import { database, failure } from '@/lib/server';
async function handleGET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const r = await database()
      .prepare(
        'SELECT revision,created_at,payload::text FROM revisions WHERE campaign_id=? AND EXISTS(SELECT 1 FROM campaigns WHERE id=campaign_id AND owner_id=?) ORDER BY revision DESC LIMIT 30',
      )
      .bind(id, requestUser().id)
      .all<{ revision: number; created_at: string; payload: string }>();
    return Response.json(
      r.results.map((x) => ({
        ...x,
        campaign: JSON.parse(x.payload),
        payload: undefined,
      })),
    );
  } catch (e) {
    return failure(e);
  }
}

export const GET = withAuth(handleGET);
