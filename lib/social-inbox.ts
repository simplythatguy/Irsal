import { z } from 'zod';
import type { InboxTemplate } from './social-inbox-contract';
import { verifiedSocialMedia, signedInboxMediaUrl } from './social-media';
import { ApiError, database, runtimeEnv } from './server';
import { requestUser } from './request-user';
import { ownedZernioGroups, zernioId } from './zernio-accounts';
import { zernio, zernioProfile, ZernioError } from './zernio';
import { object, objects } from './social-state';
import { safeWebUrl } from './social-contract';
import { executeSocialOperation, operationReceipt } from './zernio-operation';
import {
  inboxWriteSchema,
  type InboxAccount,
  type InboxConversation,
  type InboxList,
  type InboxMessage,
  type InboxThread,
} from './social-inbox-contract';
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const date = (v: unknown) =>
  typeof v === 'string' && Number.isFinite(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
const digits = (v: unknown) => text(v).replace(/\D/g, '');
type ScopedAccount = InboxAccount & {
  recipient?: string;
  activatedAt?: string;
  profileId?: string;
};

export async function inboxAccounts(): Promise<ScopedAccount[]> {
  if (!runtimeEnv().ZERNIO_API_KEY?.trim()) return [];
  const accounts: ScopedAccount[] = [];
  for (const group of await ownedZernioGroups()) {
    if (!group.provider_id) continue;
    const profile = zernioProfile(group.provider_id);
    const result = await zernio(
      `accounts?profileId=${encodeURIComponent(profile)}`,
    );
    if (!Array.isArray(result.accounts))
      throw new ZernioError('Connections could not be read.', 0);
    for (const a of objects(result.accounts)) {
      if (
        zernioId(a.profileId) !== profile ||
        a.isActive !== true ||
        a.enabled === false
      )
        continue;
      if (
        ![
          'whatsapp',
          'instagram',
          'facebook',
          'twitter',
          'bluesky',
          'reddit',
          'telegram',
          'slack',
          'discord',
        ].includes(text(a.platform))
      )
        continue;
      const id = zernioId(a._id);
      if (!/^[a-f0-9]{24}$/.test(id)) continue;
      accounts.push({
        id,
        platform: text(a.platform),
        name: text(a.displayName) || text(a.username) || text(a.platform),
        sandbox: false,
        profileId: profile,
      });
    }
  }
  // A shared sandbox is never assigned by a guessed profile or by email.
  if (runtimeEnv().ZERNIO_SANDBOX_OWNER_ID === requestUser().id) {
    const numbers = await zernio('phone-numbers'),
      sandbox = object(numbers.sandbox);
    const sessions = objects(
      (await zernio('whatsapp/sandbox/sessions')).sessions,
    ).filter(
      (s) =>
        s.status === 'active' && Date.parse(text(s.expiresAt)) > Date.now(),
    );
    if (
      sandbox.isSandbox === true &&
      /^[a-f0-9]{24}$/.test(text(sandbox.accountId)) &&
      sessions.length === 1
    ) {
      const s = sessions[0];
      accounts.push({
        id: text(sandbox.accountId),
        platform: 'whatsapp',
        name: `WhatsApp sandbox · ${digits(s.phoneE164).slice(-4)}`,
        sandbox: true,
        recipient: digits(s.phoneE164),
        expiresAt: text(s.expiresAt),
        activatedAt: text(s.activatedAt),
      });
    }
  }
  return accounts;
}
const publicAccount = ({
  recipient: _recipient,
  activatedAt: _activatedAt,
  profileId: _profileId,
  ...a
}: ScopedAccount) => a;
async function ownedAccount(id: string) {
  const a = (await inboxAccounts()).find((a) => a.id === id);
  if (!a)
    throw new ApiError('Messaging account not found in your workspace.', 404);
  return a;
}
function conversation(
  value: unknown,
  account: ScopedAccount,
): InboxConversation | null {
  const c = object(value);
  if (
    c.accountId !== account.id ||
    c.platform !== account.platform ||
    !text(c.id) ||
    (account.sandbox && digits(c.participantId) !== account.recipient)
  )
    return null;
  return {
    id: text(c.id),
    accountId: account.id,
    platform: account.platform,
    name: text(c.participantName) || text(c.participantId) || 'Conversation',
    preview: text(c.lastMessage),
    updatedAt: date(c.updatedTime ?? c.lastMessageAt),
    unread: typeof c.unreadCount === 'number' ? c.unreadCount : null,
    status: c.status === 'archived' ? 'archived' : 'active',
    sandbox: account.sandbox,
  };
}
const nextCursor = (result: Record<string, unknown>) => {
  const p = object(result.pagination);
  if (p.hasMore === true && !text(p.nextCursor))
    throw new ZernioError(
      'The next page could not be read. Try refreshing.',
      0,
    );
  return p.hasMore === true ? text(p.nextCursor) : null;
};
export async function listInbox(
  accountId?: string,
  cursor?: string,
  status = 'active',
): Promise<InboxList> {
  const accounts = await inboxAccounts(),
    account = accountId
      ? accounts.find((a) => a.id === accountId)
      : accounts[0];
  if (accountId && !account)
    throw new ApiError('Messaging account not found.', 404);
  if (!account)
    return { accounts: [], conversations: [], nextCursor: null, warnings: [] };
  const q = new URLSearchParams({
    platform: account.platform,
    limit: '50',
    status,
  });
  // The shared sandbox ignores accountId filtering. Filter both sender and
  // activated recipient on our side; never expose other sandbox threads.
  if (!account.sandbox) q.set('accountId', account.id);
  if (cursor) q.set('cursor', cursor);
  const result = await zernio(`inbox/conversations?${q}`);
  if (!Array.isArray(result.data))
    throw new ZernioError('Conversations could not be read.', 0);
  const failures = objects(object(result.meta).failedAccounts).filter(
    (a) => a.accountId === account.id,
  );
  return {
    accounts: accounts.map(publicAccount),
    conversations: objects(result.data).flatMap((c) => {
      const item = conversation(c, account);
      return item ? [item] : [];
    }),
    nextCursor: nextCursor(result),
    warnings: failures.length
      ? ['This account could not be fully refreshed. Try again shortly.']
      : [],
  };
}
async function ownedConversation(account: ScopedAccount, id: string) {
  const result = await zernio(
    `inbox/conversations/${encodeURIComponent(id)}?${new URLSearchParams({ accountId: account.id })}`,
  );
  const c = conversation(result.data, account);
  if (!c || c.id !== id)
    throw new ApiError('Conversation not found in your workspace.', 404);
  return c;
}
function message(value: unknown): InboxMessage | null {
  const m = object(value);
  if (!text(m.id) || !['incoming', 'outgoing'].includes(text(m.direction)))
    return null;
  const deleted = m.isDeleted === true || m.deliveryStatus === 'deleted';
  return {
    id: text(m.id),
    text: deleted
      ? 'Message removed'
      : text(m.message) ||
        (m.noRenderableContent
          ? 'This message is not available through the platform.'
          : ''),
    direction: m.direction as InboxMessage['direction'],
    createdAt: date(m.createdAt),
    status: text(m.deliveryStatus) || null,
    deleted,
    attachments: deleted
      ? []
      : objects(m.attachments).flatMap((a) => {
          const url = safeWebUrl(text(a.url));
          return url
            ? [
                {
                  type: text(a.type),
                  url,
                  name: text(a.filename) || 'Attachment',
                },
              ]
            : [];
        }),
  };
}
export async function inboxThread(
  accountId: string,
  id: string,
  cursor?: string,
): Promise<InboxThread> {
  const account = await ownedAccount(accountId),
    c = await ownedConversation(account, id);
  const windowed = ['whatsapp', 'instagram', 'facebook'].includes(
    account.platform,
  );
  const latestQuery = new URLSearchParams({
    accountId,
    limit: '100',
    sortOrder: 'desc',
  });
  const q = new URLSearchParams(latestQuery);
  if (cursor) q.set('cursor', cursor);
  const requested = zernio(
    `inbox/conversations/${encodeURIComponent(id)}/messages?${q}`,
  );
  const [result, latest] = await Promise.all([
    requested,
    cursor && windowed
      ? zernio(
          `inbox/conversations/${encodeURIComponent(id)}/messages?${latestQuery}`,
        )
      : requested,
  ]);
  if (!Array.isArray(result.messages) || !Array.isArray(latest.messages))
    throw new ZernioError('Messages could not be read.', 0);
  const parseMessages = (items: unknown) =>
    objects(items)
      .filter(
        (m) =>
          (!m.accountId || m.accountId === accountId) &&
          (!m.conversationId || m.conversationId === id),
      )
      .flatMap((m) => {
        const item = message(m);
        return item ? [item] : [];
      })
      .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const messages = parseMessages(result.messages);
  const latestMessages =
    latest === result ? messages : parseMessages(latest.messages);
  const incoming = Math.max(
    0,
    ...latestMessages
      .filter((m) => m.direction === 'incoming')
      .map((m) => Date.parse(m.createdAt ?? '') || 0),
    account.sandbox ? Date.parse(account.activatedAt ?? '') || 0 : 0,
  );
  const closed = windowed && Date.now() - incoming >= 24 * 3600_000;
  const db = database(),
    owner = requestUser().id;
  await db
    .prepare(`UPDATE social_operations SET status='unconfirmed',error='Delivery is unconfirmed. Check the conversation before sending again.',updated_at=now()
    WHERE owner_id=? AND account_id=? AND resource_id=? AND status='sending' AND attempted_at<now()-interval '2 minutes'`)
    .bind(owner, accountId, id)
    .run();
  const operations = await db
    .prepare(
      `SELECT request_id,status,error,response_payload FROM social_operations WHERE owner_id=? AND account_id=? AND resource_id=? ORDER BY created_at DESC LIMIT 20`,
    )
    .bind(owner, accountId, id)
    .all<{
      request_id: string;
      request_hash: string;
      status: 'queued' | 'sending' | 'accepted' | 'failed' | 'unconfirmed';
      error: string | null;
      response_payload: unknown;
    }>();
  return {
    conversation: c,
    messages,
    nextCursor: nextCursor(result),
    canReply: !closed,
    replyUnavailable: closed
      ? 'The reply window is closed or cannot be verified. Ask the contact to message again, or use an approved WhatsApp template.'
      : null,
    operations: operations.results.map(operationReceipt),
  };
}
export async function sendInboxMessage(value: unknown, origin?: string) {
  const input = inboxWriteSchema.parse(value);
  const thread = await inboxThread(input.accountId, input.conversationId);
  if (!thread.canReply) throw new ApiError(thread.replyUnavailable!, 409);
  const body: Record<string, unknown> = {
    accountId: input.accountId,
    message: input.message,
  };
  if (input.media) {
    await verifiedSocialMedia(input.media);
    if (
      !origin ||
      !input.mediaExpires ||
      input.mediaExpires < Date.now() / 1000 + 60 ||
      input.mediaExpires > Date.now() / 1000 + 86400
    )
      throw new ApiError('Reattach this media to refresh its private access.');
    const max = input.media.kind === 'image' ? 5_000_000 : 16_000_000;
    if (input.media.bytes > max)
      throw new ApiError(
        `Choose media smaller than ${max / 1_000_000} MB for messaging.`,
      );
    body.attachmentUrl = await signedInboxMediaUrl(
      origin,
      input.requestId,
      input.media.id,
      input.mediaExpires,
    );
    body.attachmentType = input.media.kind;
  }
  return executeSocialOperation({
    requestId: input.requestId,
    accountId: input.accountId,
    resourceId: input.conversationId,
    kind: 'inbox.message',
    media: input.media,
    path: `inbox/conversations/${encodeURIComponent(input.conversationId)}/messages`,
    body,
  });
}

export async function inboxTemplates(
  accountId: string,
): Promise<{ templates: InboxTemplate[]; sandbox: boolean }> {
  const account = await ownedAccount(accountId);
  if (account.platform !== 'whatsapp')
    throw new ApiError('Templates are available for WhatsApp.');
  if (account.sandbox)
    return {
      sandbox: true,
      templates: [
        {
          name: 'sandbox_start',
          language: 'en',
          category: 'SANDBOX',
          preview: 'Start a WhatsApp sandbox test conversation.',
          variables: [],
        },
      ],
    };
  const response = await zernio(
    `whatsapp/templates?${new URLSearchParams({ accountId, status: 'APPROVED' })}`,
  );
  if (!Array.isArray(response.templates))
    throw new ZernioError('Templates could not be read.', 0);
  const templates = objects(response.templates)
    .filter((t) => t.status === 'APPROVED')
    .map((t) => {
      const components = objects(t.components),
        variables: string[] = [],
        parts: string[] = [];
      for (const c of components) {
        const values =
          c.type === 'BUTTONS'
            ? objects(c.buttons).map(
                (b) => text(b.text) + (text(b.url) ? ': ' + text(b.url) : ''),
              )
            : [text(c.text)];
        for (const value of values) {
          const indices = new Map<string, number>();
          parts.push(
            value.replace(/\{\{([^}]+)\}\}/g, (_match, key: string) => {
              if (!indices.has(key)) {
                variables.push(`${text(c.type).toLowerCase()}: ${key}`);
                indices.set(key, variables.length);
              }
              return `{{${indices.get(key)}}}`;
            }),
          );
        }
      }
      return {
        name: text(t.name),
        language: text(t.language),
        category: text(t.category),
        preview: parts.filter(Boolean).join('\n'),
        variables,
      };
    });
  return { templates, sandbox: false };
}
const startSchema = z
  .object({
    requestId: z.uuid(),
    accountId: z.string().min(1).max(100),
    recipient: z.string().max(40).optional(),
    templateName: z.string().min(1).max(512),
    templateLanguage: z.string().min(1).max(30),
    params: z.array(z.string().min(1).max(1000)).max(30),
    confirmed: z.literal(true),
  })
  .strict();
export async function startInboxConversation(value: unknown) {
  const input = startSchema.parse(value),
    account = await ownedAccount(input.accountId);
  const recipient = account.sandbox
    ? account.recipient
    : digits(input.recipient);
  if (!recipient || !/^\d{8,15}$/.test(recipient))
    throw new ApiError('Enter a phone number including its country code.');
  const template = (await inboxTemplates(account.id)).templates.find(
    (t) =>
      t.name === input.templateName && t.language === input.templateLanguage,
  );
  if (!template || template.variables.length !== input.params.length)
    throw new ApiError(
      'Review the current approved template and fill every variable.',
    );
  return executeSocialOperation({
    requestId: input.requestId,
    accountId: account.id,
    resourceId: `recipient:${recipient}`,
    kind: 'inbox.template',
    path: 'inbox/conversations',
    body: {
      accountId: account.id,
      participantId: recipient,
      templateName: template.name,
      templateLanguage: template.language,
      templateParams: input.params,
    },
  });
}

export async function updateInboxConversation(value: unknown) {
  const input = z
    .object({
      requestId: z.uuid(),
      accountId: z.string().min(1).max(100),
      conversationId: z.string().min(1).max(1000),
      action: z.enum(['archive', 'reopen', 'read']),
    })
    .strict()
    .parse(value);
  const account = await ownedAccount(input.accountId);
  await ownedConversation(account, input.conversationId);
  return executeSocialOperation({
    requestId: input.requestId,
    accountId: account.id,
    resourceId: `thread-state:${input.conversationId}`,
    kind: `inbox.${input.action}`,
    path: `inbox/conversations/${encodeURIComponent(input.conversationId)}${input.action === 'read' ? '/read' : ''}`,
    method: input.action === 'read' ? 'POST' : 'PUT',
    body: {
      accountId: account.id,
      ...(input.action === 'read'
        ? {}
        : { status: input.action === 'archive' ? 'archived' : 'active' }),
    },
  });
}
