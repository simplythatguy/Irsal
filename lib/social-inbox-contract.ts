import { z } from 'zod';
import { socialMediaSchema } from './social-contract';
export type InboxAccount = {
  id: string;
  platform: string;
  name: string;
  sandbox: boolean;
  expiresAt?: string;
};
export type InboxConversation = {
  id: string;
  accountId: string;
  platform: string;
  name: string;
  preview: string;
  updatedAt: string | null;
  unread: number | null;
  status: 'active' | 'archived';
  sandbox: boolean;
};
export type InboxMessage = {
  id: string;
  text: string;
  direction: 'incoming' | 'outgoing';
  createdAt: string | null;
  status: string | null;
  deleted: boolean;
  attachments: { type: string; url: string; name: string }[];
};
export type InboxList = {
  accounts: InboxAccount[];
  conversations: InboxConversation[];
  nextCursor: string | null;
  warnings: string[];
};
export type InboxThread = {
  conversation: InboxConversation;
  messages: InboxMessage[];
  nextCursor: string | null;
  canReply: boolean;
  replyUnavailable: string | null;
  operations: InboxOperation[];
};
export type InboxOperation = {
  requestId: string;
  status: 'queued' | 'sending' | 'accepted' | 'failed' | 'unconfirmed';
  messageId?: string;
  conversationId?: string;
  resourceId?: string;
  error: string | null;
};
export const inboxWriteSchema = z
  .object({
    requestId: z.uuid(),
    accountId: z.string().min(1).max(100),
    conversationId: z.string().min(1).max(1000),
    message: z.string().trim().max(4000),
    media: socialMediaSchema.optional(),
    mediaExpires: z.number().int().optional(),
  })
  .strict()
  .refine((v) => !!v.message || !!v.media, 'Write a message or attach media.');

export type InboxTemplate = {
  name: string;
  language: string;
  category: string;
  preview: string;
  variables: string[];
};
