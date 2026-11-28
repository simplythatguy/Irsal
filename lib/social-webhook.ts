import { ApiError, database, runtimeEnv } from './server';
import { object } from './social-state';

export async function verifyPostproxyWebhook(
  raw: string,
  header: string,
  secret: string,
  now = Date.now(),
) {
  const entries = header.split(',').map((p) => p.trim().split('='));
  const timestamp = entries.find(([k]) => k === 't')?.[1];
  const signatures = entries.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (
    !timestamp ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(now / 1000 - Number(timestamp)) > 300 ||
    !secret
  )
    return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  for (const sig of signatures) {
    if (!/^[a-f0-9]{64}$/.test(sig)) continue;
    const bytes = Uint8Array.from(sig.match(/.{2}/g)!, (x) => parseInt(x, 16));
    if (
      await crypto.subtle.verify(
        'HMAC',
        key,
        bytes,
        new TextEncoder().encode(`${timestamp}.${raw}`),
      )
    )
      return true;
  }
  return false;
}
export async function receivePostproxyWebhook(request: Request) {
  const modern = request.headers.has('x-zernio-signature');
  const secret = modern
    ? runtimeEnv().ZERNIO_WEBHOOK_SECRET
    : runtimeEnv().POSTPROXY_WEBHOOK_SECRET;
  if (!secret) throw new ApiError('Webhook unavailable.', 503);
  if (Number(request.headers.get('content-length')) > 256000)
    throw new ApiError('Payload too large.', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError('Invalid event.');
  const decoder = new TextDecoder();
  let raw = '',
    bytes = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes > 256000) {
      await reader.cancel();
      throw new ApiError('Payload too large.', 413);
    }
    raw += decoder.decode(part.value, { stream: true });
  }
  raw += decoder.decode();
  if (
    !(modern
      ? await verifyZernioWebhook(
          raw,
          request.headers.get('x-zernio-signature') ?? '',
          secret,
        )
      : await verifyPostproxyWebhook(
          raw,
          request.headers.get('x-postproxy-signature') ?? '',
          secret,
        ))
  )
    throw new ApiError('Invalid signature.', 401);
  let event: Record<string, unknown>;
  try {
    event = object(JSON.parse(raw));
  } catch {
    throw new ApiError('Invalid event.');
  }
  if (modern)
    return receiveZernioEvent(event, request.headers.get('x-zernio-event-id'));
  const data = object(object(event.data).object);
  const type = typeof event.type === 'string' ? event.type : '';
  const id = type.startsWith('platform_post.')
    ? data.post_id
    : type.startsWith('post.')
      ? data.id
      : null;
  if (typeof id === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(id)) {
    const rows = await database()
      .prepare(`SELECT d.id FROM social_deliveries d JOIN studio_users u ON u.id=d.owner_id AND u.enabled=1
      WHERE d.provider_post_id=? AND COALESCE(d.payload#>>'{account,provider}','postproxy')='postproxy' AND d.status NOT IN ('cancelled','deleted') LIMIT 50`)
      .bind(id)
      .all<{ id: string }>();
    // The signed notification is only a hint. Fetch the authoritative, group-scoped post.
    for (const row of rows.results) {
      if (type === 'platform_post.insights')
        await database()
          .prepare(
            "UPDATE social_deliveries SET stats_synced_at=NULL WHERE id=? AND status='published'",
          )
          .bind(row.id)
          .run();
      await runtimeEnv().PUBLISH_QUEUE?.send({ id: row.id, kind: 'sync' });
    }
  }
  if (type.startsWith('profile.') && typeof data.profile_group_id === 'string')
    await database()
      .prepare(
        "UPDATE social_accounts SET refreshed_at='1970-01-01' WHERE group_id=?",
      )
      .bind(data.profile_group_id)
      .run();
  return Response.json({ received: true });
}

export async function verifyZernioWebhook(
  raw: string,
  signature: string,
  secret: string,
) {
  if (!secret || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify(
    'HMAC',
    key,
    Uint8Array.from(signature.match(/.{2}/g)!, (byte) => parseInt(byte, 16)),
    new TextEncoder().encode(raw),
  );
}

async function receiveZernioEvent(
  event: Record<string, unknown>,
  headerId: string | null,
) {
  const id = typeof event.id === 'string' ? event.id : headerId;
  const type = typeof event.event === 'string' ? event.event : '';
  if (!id || id.length > 200 || (headerId && headerId !== id))
    throw new ApiError('Invalid event.');
  const db = database();
  if (
    await db
      .prepare(
        "SELECT event_id FROM social_webhook_events WHERE provider='zernio' AND event_id=?",
      )
      .bind(id)
      .first()
  )
    return Response.json({ received: true });
  // Persist the hint with the deduplication receipt in one transaction. A lost
  // queue notification is recovered by the existing due-delivery dispatcher.
  const postId = object(event.post).id;
  const statements = [
    db
      .prepare(`INSERT INTO social_webhook_events(provider,event_id)
    VALUES('zernio',?) ON CONFLICT DO NOTHING`)
      .bind(id),
  ];
  if (
    typeof postId === 'string' &&
    /^[a-f0-9]{24}$/.test(postId) &&
    type.startsWith('post.')
  ) {
    statements.push(
      db
        .prepare(`UPDATE social_deliveries d SET next_attempt_at=LEAST(next_attempt_at,now()),
      stats_synced_at=CASE WHEN status='published' THEN NULL ELSE stats_synced_at END
      WHERE provider_post_id=? AND payload#>>'{account,provider}'='zernio'
      AND first_attempt_at IS NOT NULL AND status NOT IN ('cancelled','deleted')
      AND EXISTS(SELECT 1 FROM studio_users u WHERE u.id=d.owner_id AND u.enabled=1)`)
        .bind(postId),
    );
  }
  const accountId = object(event.account).accountId;
  if (
    typeof accountId === 'string' &&
    /^[a-f0-9]{24}$/.test(accountId) &&
    type.startsWith('account.')
  )
    statements.push(
      db
        .prepare(`UPDATE social_accounts SET refreshed_at='1970-01-01'
      WHERE id=? AND payload->>'provider'='zernio'`)
        .bind(`zernio:${accountId}`),
    );
  if (
    type === 'analytics.synced' &&
    typeof accountId === 'string' &&
    /^[a-f0-9]{24}$/.test(accountId)
  )
    statements.push(
      db
        .prepare(`UPDATE social_deliveries d SET stats_synced_at=NULL,next_attempt_at=LEAST(next_attempt_at,now())
      WHERE payload#>>'{account,provider}'='zernio' AND payload#>>'{account,profileId}'=? AND status='published'
      AND EXISTS(SELECT 1 FROM studio_users u WHERE u.id=d.owner_id AND u.enabled=1)`)
        .bind(accountId),
    );
  await db.batch(statements);
  return Response.json({ received: true });
}
