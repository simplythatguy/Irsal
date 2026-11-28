import { api } from './client';
import type { InboxOperation } from './social-inbox-contract';
/** Reconcile a saved operation before any replay. Only a never-attempted
 * queued request (or one never received) may submit the original body again. */
export async function socialWrite(
  url: string,
  payload: { requestId: string } & Record<string, unknown>,
  method = 'POST',
  checking = false,
): Promise<InboxOperation> {
  const receiptUrl = `/api/social/operations/${encodeURIComponent(payload.requestId)}`;
  if (checking) {
    try {
      const saved = await api<InboxOperation>(receiptUrl);
      if (saved.status !== 'queued') return saved;
    } catch (error) {
      if ((error as { status?: number }).status !== 404) throw error;
    }
  }
  try {
    return await api<InboxOperation>(url, {
      method,
      body: JSON.stringify(payload),
    });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status && [400, 404, 409, 422, 429].includes(status)) {
      try {
        return await api<InboxOperation>(receiptUrl);
      } catch (readError) {
        if ((readError as { status?: number }).status === 404)
          Object.assign(error as Error, { safeToEdit: true });
      }
    }
    throw error;
  }
}
