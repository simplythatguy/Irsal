// Host Message calls. Preparing a review sends nothing; only an explicit
// native confirmation queues the exact reviewed recipients.
import { api } from './client';
import type {
  MessageAudience,
  MessageBatch,
  MessageOverview,
} from './event-messages';

const base = (eventId: string) =>
  '/api/events/' + encodeURIComponent(eventId) + '/messages';
const post = <T>(url: string, body: unknown) =>
  api<T>(url, { method: 'POST', body: JSON.stringify(body) });

export const readEventMessages = (eventId: string) =>
  api<MessageOverview>(base(eventId));
export const readEventMessage = (eventId: string, batchId: string) =>
  api<MessageBatch>(base(eventId) + '/' + encodeURIComponent(batchId));
export const reviewEventMessage = (
  eventId: string,
  input: {
    requestId: string;
    audience: MessageAudience;
    message: string;
    sendAt?: string | null;
  },
) => post<MessageBatch>(base(eventId) + '/review', input);
export const confirmEventMessage = (
  eventId: string,
  batch: Pick<MessageBatch, 'id' | 'revision'>,
) =>
  post<MessageBatch>(
    base(eventId) + '/' + encodeURIComponent(batch.id) + '/confirm',
    { revision: batch.revision, confirmed: true },
  );
export const cancelEventMessage = (
  eventId: string,
  batch: Pick<MessageBatch, 'id' | 'revision'>,
) =>
  post<MessageBatch>(
    base(eventId) + '/' + encodeURIComponent(batch.id) + '/cancel',
    { revision: batch.revision, confirmed: true },
  );
