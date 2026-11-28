// Host Invite calls. Preparing a review sends nothing; only an explicit
// native confirmation queues the exact reviewed invitations.
import { api } from './client';
import type { InvitationOverview, MessageBatch } from './event-messages';

const base = (eventId: string) =>
  '/api/events/' + encodeURIComponent(eventId) + '/invitations';
const post = <T>(url: string, body: unknown) =>
  api<T>(url, { method: 'POST', body: JSON.stringify(body) });

export const readEventInvitations = (eventId: string) =>
  api<InvitationOverview>(base(eventId));
export const readEventInvitationBatch = (eventId: string, batchId: string) =>
  api<MessageBatch>(base(eventId) + '/' + encodeURIComponent(batchId));
export const reviewEventInvitations = (
  eventId: string,
  input: {
    requestId: string;
    people: { email: string; name?: string }[];
    note?: string;
    sendAt?: string | null;
  },
) => post<MessageBatch>(base(eventId) + '/review', input);
export const confirmEventInvitations = (
  eventId: string,
  batch: Pick<MessageBatch, 'id' | 'revision'>,
) =>
  post<MessageBatch>(
    base(eventId) + '/' + encodeURIComponent(batch.id) + '/confirm',
    { revision: batch.revision, confirmed: true },
  );
export const cancelEventInvitations = (
  eventId: string,
  batch: Pick<MessageBatch, 'id' | 'revision'>,
) =>
  post<MessageBatch>(
    base(eventId) + '/' + encodeURIComponent(batch.id) + '/cancel',
    { revision: batch.revision, confirmed: true },
  );
