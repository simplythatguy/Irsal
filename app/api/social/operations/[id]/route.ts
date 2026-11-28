import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { ApiError, database, failure } from '@/lib/server';
import { operationReceipt } from '@/lib/zernio-operation';
import type { InboxOperation } from '@/lib/social-inbox-contract';
export const GET = withAuth(
  async (_request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      const owner = requestUser().id;
      await rateLimit(`operation-read:${owner}`, 240, 3600);
      const id = z.uuid().parse((await context.params).id);
      await database()
        .prepare(`UPDATE social_operations SET status='unconfirmed',error='This action is unconfirmed. Refresh its results before trying again.',updated_at=now()
 WHERE owner_id=? AND request_id=? AND status='sending' AND attempted_at<now()-interval '2 minutes'`)
        .bind(owner, id)
        .run();
      const row = await database()
        .prepare(
          'SELECT request_id,request_hash,status,response_payload,error FROM social_operations WHERE owner_id=? AND request_id=?',
        )
        .bind(owner, id)
        .first<{
          request_id: string;
          request_hash: string;
          status: InboxOperation['status'];
          response_payload: unknown;
          error: string | null;
        }>();
      if (!row)
        throw new ApiError(
          'No saved action was found. Return to the original form and try the same request.',
          404,
        );
      return Response.json(operationReceipt(row), {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    } catch (e) {
      return failure(e);
    }
  },
);
