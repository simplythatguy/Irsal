'use client';
import type { Campaign } from '@/lib/document';
import type { ManageRow } from './event-slots';
import { EventGuestsEmails, EventGuestsHub, EventGuestsSessions, EventGuestsTool } from './event-guests';
import { ManagePosts } from './event-monitoring';

export type ManageToolRow = Extract<
  ManageRow,
  'tickets' | 'questions' | 'page' | 'discounts' | 'orders' | 'reports' | 'emails' | 'hub' | 'sessions' | 'posts'
>;

/** The native tool a Manage row opens as a screen with Back. */
export default function ManageRowTool({
  campaign,
  row,
  onDetails,
}: {
  campaign: Campaign;
  row: ManageToolRow;
  onDetails: () => void;
}) {
  switch (row) {
    case 'posts':
      return <ManagePosts eventId={campaign.id} />;
    case 'emails':
      return <EventGuestsEmails campaign={campaign} />;
    case 'hub':
      return <EventGuestsHub campaign={campaign} />;
    case 'sessions':
      return <EventGuestsSessions campaign={campaign} />;
    default:
      return <EventGuestsTool key={campaign.id} campaign={campaign} view={row} onDetails={onDetails} />;
  }
}
