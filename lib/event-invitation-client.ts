// Public invitation capability client. The guest event page reads the
// private `#invitation=<token>` fragment and uses only these calls. The token
// travels only in request bodies, never in a URL.
import { api } from './client';
import type { RsvpReceipt } from './event-operations';

export type PublicInvitationStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'expired';

export type PublicInvitation = {
  status: PublicInvitationStatus;
  inviterName: string;
  note: string | null;
  guestName: string | null;
};

/**
 * Accepting returns the same body as the public RSVP submission
 * (`POST /api/events/public/:slug`), so the page reuses its You're in and
 * ticket handling unchanged. `registration.status` is `waitlist` when the
 * event was full.
 */
export type PublicInvitationAcceptance = {
  invitation: PublicInvitation;
  registration: RsvpReceipt;
};

const invitationUrl = (slug: string, action = '') =>
  '/api/events/public/' +
  encodeURIComponent(slug) +
  '/invitation' +
  (action ? '/' + action : '');
const post = <T>(url: string, body: unknown) =>
  api<T>(url, { method: 'POST', body: JSON.stringify(body) });

export function readPublicInvitation(
  slug: string,
  token: string,
): Promise<PublicInvitation> {
  return post(invitationUrl(slug), { token });
}

/**
 * `manageToken` is the guest's new private confirmation capability (64 hex
 * characters), created in the browser exactly as for a public RSVP. Retry
 * with the same `requestId` and body to replay the original acceptance.
 */
export function acceptPublicInvitation(
  slug: string,
  token: string,
  input: {
    requestId: string;
    manageToken: string;
    name?: string;
    ticketId?: string;
    answers?: unknown;
  },
): Promise<PublicInvitationAcceptance> {
  return post(invitationUrl(slug, 'accept'), { token, ...input });
}

export function declinePublicInvitation(
  slug: string,
  token: string,
  input: { requestId: string },
): Promise<PublicInvitation> {
  return post(invitationUrl(slug, 'decline'), { token, ...input });
}
