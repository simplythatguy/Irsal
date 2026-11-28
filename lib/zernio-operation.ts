import { ApiError, database } from './server';
import { requestUser } from './request-user';
import { sha256 } from './social-media';
import { canonicalJson, object } from './social-state';
import { zernio, ZernioError } from './zernio';
import type { SocialMedia } from './social-contract';
import type { InboxOperation } from './social-inbox-contract';

type Operation = {
  request_id: string;
  request_hash: string;
  status: InboxOperation['status'];
  response_payload: unknown;
  error: string | null;
};
export const operationReceipt = (row: Operation): InboxOperation => ({
  requestId: row.request_id,
  status: row.status,
  error: row.error,
  ...(typeof object(row.response_payload).resourceId === 'string'
    ? { resourceId: String(object(row.response_payload).resourceId) }
    : {}),
  ...(typeof object(row.response_payload).conversationId === 'string'
    ? { conversationId: String(object(row.response_payload).conversationId) }
    : {}),
  ...(typeof object(row.response_payload).messageId === 'string'
    ? { messageId: String(object(row.response_payload).messageId) }
    : {}),
});

/** Inbox idempotency only caches successful responses. Record before calling;
 * a timeout/5xx never becomes an automatic second message. */
export async function executeSocialOperation(input: {
  requestId: string;
  accountId: string;
  resourceId: string;
  kind: string;
  path: string;
  method?: string;
  body: Record<string, unknown>;
  media?: SocialMedia;
}) {
  const db = database(),
    owner = requestUser().id;
  const hash = await sha256(canonicalJson(input));
  await db
    .prepare(`INSERT INTO social_operations(id,owner_id,request_id,kind,account_id,resource_id,request_hash,request_payload)
    VALUES(?,?,?,?,?,?,?,?::jsonb) ON CONFLICT(owner_id,request_id) DO NOTHING`)
    .bind(
      crypto.randomUUID(),
      owner,
      input.requestId,
      input.kind,
      input.accountId,
      input.resourceId,
      hash,
      canonicalJson(input),
    )
    .run();
  const read = async () =>
    (await db
      .prepare(
        'SELECT * FROM social_operations WHERE owner_id=? AND request_id=?',
      )
      .bind(owner, input.requestId)
      .first<Operation>())!;
  const previous = await read();
  if (previous.request_hash !== hash)
    throw new ApiError(
      'This request was already used for different content.',
      409,
    );
  if (previous.status !== 'queued') return operationReceipt(previous);
  let claimed;
  try {
    claimed = await db
      .prepare(`UPDATE social_operations SET status='sending',attempted_at=now(),updated_at=now()
      WHERE owner_id=? AND request_id=? AND status='queued' AND NOT EXISTS(
        SELECT 1 FROM social_operations o WHERE o.owner_id=? AND o.account_id=? AND o.resource_id=?
        AND o.attempted_at>now()-interval '6 seconds') RETURNING id`)
      .bind(owner, input.requestId, owner, input.accountId, input.resourceId)
      .first();
  } catch {
    throw new ApiError(
      'A message is already sending in this conversation. Try again in a moment.',
      409,
    );
  }
  if (!claimed) {
    const latest = await read();
    if (latest.status === 'queued')
      throw new ApiError(
        'Please wait a few seconds before sending another message.',
        429,
      );
    return operationReceipt(latest);
  }
  try {
    const result = await zernio(input.path, {
      method: input.method ?? 'POST',
      headers: {
        'Idempotency-Key': `irsal-operation-${owner}-${input.requestId}`,
      },
      body: canonicalJson(input.body),
    });
    if (
      input.method !== 'DELETE' &&
      result.success !== true &&
      result.status !== 'success' &&
      typeof result.commentId !== 'string' &&
      !result.messageId &&
      !object(result.data).id &&
      !object(result.message).id
    )
      throw new ZernioError(
        'The service has not confirmed this action. Check the conversation before sending again.',
        0,
      );
    const response = {
      messageId:
        result.messageId ??
        object(result.data).messageId ??
        object(result.data).id ??
        object(result.message).id,
      conversationId:
        object(result.data).conversationId ?? result.conversationId,
      resourceId:
        object(result.contact).id ??
        object(result.broadcast).id ??
        object(result.sequence).id ??
        object(result.automation).id ??
        object(result.workflow).id,
    };
    await db
      .prepare(
        "UPDATE social_operations SET status='accepted',response_payload=?::jsonb,updated_at=now() WHERE owner_id=? AND request_id=?",
      )
      .bind(JSON.stringify(response), owner, input.requestId)
      .run();
  } catch (error) {
    const ambiguous =
      !(error instanceof ZernioError) ||
      error.providerStatus === 0 ||
      error.providerStatus >= 500 ||
      error.providerStatus === 408 ||
      error.providerStatus === 409;
    await db
      .prepare(
        'UPDATE social_operations SET status=?,error=?,updated_at=now() WHERE owner_id=? AND request_id=?',
      )
      .bind(
        ambiguous ? 'unconfirmed' : 'failed',
        ambiguous
          ? 'Delivery is unconfirmed. Check the conversation before sending again.'
          : (error as Error).message,
        owner,
        input.requestId,
      )
      .run();
  }
  return operationReceipt(await read());
}
