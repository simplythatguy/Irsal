import type { ReactNode } from 'react';
import type { Campaign } from '@/lib/document';
import type { WorkspaceIndex } from '@/lib/workspace';
import type { StudioNavigationDestination } from '@/lib/studio-navigation';
import type { StudioRoute } from '@/lib/studio-route';

/**
 * Slot contract between the Studio shell (`main.tsx`) and the screens workstreams B, C and D own.
 * Each event screen is one lazy module registered in `event-screens.tsx` that receives exactly
 * one of these props objects. The shell owns routing, loading, saving and native dialogs; a slot
 * opens places only through `onOpen`/`href` and changes the event only through the callbacks here.
 */

export type EventRoute = Extract<StudioRoute, { kind: 'event' }>;

/** Event actions the shell runs through today's native reviews and saves. */
export type EventAction = 'pin' | 'rename' | 'duplicate' | 'settle' | 'archive' | 'delete' | 'discard';

/** Lifecycle actions that open today's native review or run today's reversible action. */
export type EventLifecycleAction = 'settle' | 'archive' | 'delete';

/** Shared by every event slot. */
export type EventSlotBase = {
  /** The private saved event (an unsaved draft has `id === 'draft'` and `revision === 0`). */
  campaign: Campaign;
  route: EventRoute;
  index: WorkspaceIndex;
  /** The new hash for a destination of this event, organization and team. */
  href: (destination: StudioNavigationDestination) => string;
  /** Opens a destination of this event (pushes history; never runs an action). */
  onOpen: (destination: StudioNavigationDestination) => void;
};

/** `EventPageSlot` at `#event/:id`. Workstream B mounts `components/event-page/host-event-page.tsx`. */
export type EventPageSlotProps = EventSlotBase & {
  /** Caret-only inline rename through the shell's revision-checked save. */
  onRename: (name: string) => Promise<unknown> | void;
  /** Opens today's native Copy event review (Run it again). */
  onCopy: () => void;
  /** Opens today's native page publication review as a sheet over the event page. */
  onPublish?: () => void;
  /** Runs today's Reopen event action with its owner and revision checks. */
  onReopen?: () => void;
  /** View as guest, owned by the route (`?as=guest`) so the top bar's eye can open it. */
  guestView?: boolean;
  onGuestView?: (guest: boolean) => void;
  /** The shell's event actions, which join the page's More menu (the one event menu). */
  moreItems?: { label: string; onSelect: () => void }[];
  /** Puts a prepared request in the event composer, unsent; only the host's Send submits it. */
  onPrepareRequest?: (text: string) => void;
  /** Posters to choose from that have no canvas yet are still being made. */
  posterMaking?: boolean;
  /** Use this on a poster to choose from. */
  onChoosePoster?: (id: string) => void;
  /** Opens one poster in Canvas. */
  onOpenPoster?: (id: string) => void;
};

/** Manage row words at `#event/:id/manage/:row`. */
export const MANAGE_ROWS = [
  'details', 'branding', 'tickets', 'questions', 'page', 'discounts', 'orders', 'emails',
  'posts', 'share-accounts', 'checklist', 'run-of-show', 'budget', 'notes', 'check-in',
  'sessions', 'hub', 'reports', 'series',
] as const;
export type ManageRow = (typeof MANAGE_ROWS)[number];

/** `ManageRowSlot` at `#event/:id/manage[/row]`. Workstream D refines `components/studio/event-manage.tsx`. */
export type ManageSlotProps = EventSlotBase & {
  row: ManageRow | null;
  /**
   * The native tool for the open row, wired by the shell (Event details sections, Guests subviews,
   * posts), or null for rows that open another screen.
   */
  tool: ReactNode;
  onCopy: () => void;
  onLifecycle: (action: EventLifecycleAction) => void;
};

/** `InviteSlot` and `MessageSlot` at `#event/:id/invite` and `#event/:id/message`. Workstream D builds both. */
export type InviteSlotProps = EventSlotBase;
export type MessageSlotProps = EventSlotBase;

/** `SheetSlot`: the Chat panel opened by `?chat=open` on any event hash, docked beside the screen (a sheet on phones). */
export type ChatSheetSlotProps = {
  open: boolean;
  onClose: () => void;
  /** Today's EventChat transcript, wired by the shell. */
  chat: ReactNode;
  /** The one composer; it moves into the sheet while the sheet is open. */
  composer: ReactNode;
  /** The Running panel, which sits under the panel's header while the panel is open. */
  running?: ReactNode;
};

/** `ComposerSlot`: the composer row at the bottom of every host event screen. */
export type ComposerSlotProps = {
  composer: ReactNode;
  onConversation: () => void;
  unread: boolean;
};
