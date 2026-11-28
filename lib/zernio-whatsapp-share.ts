import { ApiError } from './server';
import { requireZernioAccount } from './zernio-accounts';
import { zernio, ZernioError } from './zernio';
import { object, objects } from './social-state';
import type { PublishTarget, SocialAccount } from './social-contract';

const text = (value: unknown) => (typeof value === 'string' ? value : '');
import type { ShareRecipients } from './share-audio';

export async function shareRecipients(
  accountId: string,
  cursor?: string,
): Promise<ShareRecipients> {
  const account = await requireZernioAccount(accountId);
  if (account.platform !== 'whatsapp')
    throw new ApiError('Choose a WhatsApp account.');
  const query = new URLSearchParams({
    accountId: account.profileId,
    platform: 'whatsapp',
    limit: '50',
    status: 'active',
  });
  if (cursor) query.set('cursor', cursor);
  const result = await zernio(`inbox/conversations?${query}`);
  if (
    !Array.isArray(result.data) ||
    objects(object(result.meta).failedAccounts).some(
      (a) => a.accountId === account.profileId,
    )
  )
    throw new ZernioError('Contacts and groups could not be read.', 0);
  const page = object(result.pagination);
  if (page.hasMore === true && !text(page.nextCursor))
    throw new ZernioError('The next page of recipients could not be read.', 0);
  return {
    choices: objects(result.data)
      .filter(
        (c) =>
          c.accountId === account.profileId &&
          c.platform === 'whatsapp' &&
          text(c.id),
      )
      .map((c) => ({
        id: text(c.id),
        name: (
          text(c.participantName) ||
          text(c.participantId) ||
          'Conversation'
        ).slice(0, 200),
      })),
    nextCursor: page.hasMore === true ? text(page.nextCursor) : null,
  };
}

/** Read and validate the exact account/thread at review and again when a schedule comes due. */
export async function validateWhatsAppShare(
  account: SocialAccount,
  conversationId: string,
  sendingAt = Date.now(),
) {
  if (account.provider !== 'zernio' || account.platform !== 'whatsapp')
    throw new ApiError('Choose a WhatsApp account.');
  const query = new URLSearchParams({ accountId: account.profileId });
  const response = await zernio(
    `inbox/conversations/${encodeURIComponent(conversationId)}?${query}`,
  );
  const c = object(response.data);
  if (
    c.id !== conversationId ||
    c.accountId !== account.profileId ||
    c.platform !== 'whatsapp'
  )
    throw new ApiError('Conversation not found in your workspace.', 404);
  query.set('limit', '100');
  query.set('sortOrder', 'desc');
  const result = await zernio(
    `inbox/conversations/${encodeURIComponent(conversationId)}/messages?${query}`,
  );
  if (!Array.isArray(result.messages))
    throw new ZernioError('The messaging window could not be checked.', 0);
  const incoming = Math.max(
    0,
    ...objects(result.messages)
      .filter(
        (m) =>
          (!m.accountId || m.accountId === account.profileId) &&
          (!m.conversationId || m.conversationId === conversationId) &&
          (m.direction === 'inbound' ||
            m.direction === 'incoming' ||
            m.isFromMe === false ||
            m.senderType === 'contact'),
      )
      .map(
        (m) =>
          Date.parse(text(m.createdTime || m.createdAt || m.timestamp)) || 0,
      ),
  );
  if (sendingAt - incoming >= 24 * 3600_000 || incoming > Date.now() + 60_000)
    throw new ApiError(
      'This contact or group needs an open 24-hour messaging window. Approved-template conversations are available in Inbox.',
      409,
    );
  return {
    id: conversationId,
    name: (
      text(c.participantName) ||
      text(c.participantId) ||
      'Conversation'
    ).slice(0, 200),
  };
}

export function whatsappShareRequest(
  target: PublishTarget,
  account: SocialAccount,
  urls: string[],
) {
  if (
    !target.options.conversationId ||
    account.platform !== 'whatsapp' ||
    target.media.length !== 1 ||
    urls.length !== 1
  )
    throw new ApiError('Choose a conversation and one poster.');
  return {
    path: `inbox/conversations/${encodeURIComponent(target.options.conversationId)}/messages`,
    body: {
      accountId: account.profileId,
      message: target.caption,
      attachmentUrl: urls[0],
      attachmentType: 'image',
    },
  };
}

function messagePost(
  message: Record<string, unknown>,
  account: SocialAccount,
  id: string,
) {
  const status = text(message.deliveryStatus || message.status);
  return {
    id,
    profile_group_id: account.groupId,
    platforms: [
      {
        platform: 'whatsapp',
        profile_id: account.profileId,
        status: ['delivered', 'read', 'played'].includes(status)
          ? 'published'
          : status === 'failed'
            ? 'failed'
            : 'processing',
        error: text(object(message.deliveryError).message) || undefined,
        attempted_at: text(message.deliveredAt || message.readAt) || undefined,
      },
    ],
  };
}

export async function createWhatsAppShare(
  request: Record<string, unknown>,
  account: SocialAccount,
  key: string,
) {
  const path = text(request.path),
    body = object(request.body);
  if (
    !/^inbox\/conversations\/[^/]+\/messages$/.test(path) ||
    body.accountId !== account.profileId
  )
    throw new ApiError('Invalid message destination.');
  const result = await zernio(path, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    body: JSON.stringify(body),
  });
  const data = object(result.data),
    id = text(data.messageId || result.messageId || object(result.message).id);
  if (
    result.success === false ||
    data.partialFailure ||
    result.partialFailure ||
    !id
  )
    throw new ZernioError(
      'Message delivery is unconfirmed. Check the conversation before sending again.',
      0,
    );
  return messagePost({}, account, id);
}

export async function readWhatsAppShare(
  id: string,
  account: SocialAccount,
  conversationId: string,
) {
  const query = new URLSearchParams({
    accountId: account.profileId,
    limit: '100',
    sortOrder: 'desc',
  });
  // Exact provider message IDs, never text matching or a missing-list inference.
  const result = await zernio(
    `inbox/conversations/${encodeURIComponent(conversationId)}/messages?${query}`,
  );
  if (!Array.isArray(result.messages))
    throw new ZernioError('Message status could not be read.', 0);
  const message = objects(result.messages).find(
    (m) =>
      (m.id === id || m.platformMessageId === id) &&
      (!m.accountId || m.accountId === account.profileId) &&
      (!m.conversationId || m.conversationId === conversationId),
  );
  if (!message)
    throw new ZernioError(
      'Message delivery is unconfirmed. Check the conversation before sending again.',
      0,
    );
  return messagePost(message, account, id);
}
