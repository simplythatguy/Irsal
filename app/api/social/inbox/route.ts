import { z } from 'zod';
import { withAuth, rateLimit } from '@/lib/auth';
import { requestUser } from '@/lib/request-user';
import { failure, readJson } from '@/lib/server';
import {
  listInbox,
  inboxThread,
  sendInboxMessage,
  updateInboxConversation,
} from '@/lib/social-inbox';
export const GET = withAuth(async (request: Request) => {
  try {
    await rateLimit(`inbox-read:${requestUser().id}`, 360, 3600);
    const q = new URL(request.url).searchParams;
    const account = z
      .string()
      .min(1)
      .max(100)
      .optional()
      .parse(q.get('account') ?? undefined);
    const conversation = z
      .string()
      .min(1)
      .max(1000)
      .optional()
      .parse(q.get('conversation') ?? undefined);
    const cursor = z
      .string()
      .max(16000)
      .optional()
      .parse(q.get('cursor') ?? undefined);
    const status = z
      .enum(['active', 'archived'])
      .parse(q.get('status') ?? 'active');
    const result = conversation
      ? await inboxThread(z.string().parse(account), conversation, cursor)
      : await listInbox(account, cursor, status);
    return Response.json(result, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (e) {
    return failure(e);
  }
});
export const POST = withAuth(async (request: Request) => {
  try {
    await rateLimit(`inbox-write:${requestUser().id}`, 120, 3600);
    return Response.json(
      await sendInboxMessage(
        await readJson(request),
        new URL(request.url).origin,
      ),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return failure(e);
  }
});

export const PATCH = withAuth(async (request: Request) => {
  try {
    await rateLimit(`inbox-write:${requestUser().id}`, 120, 3600);
    return Response.json(
      await updateInboxConversation(await readJson(request)),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return failure(e);
  }
});
