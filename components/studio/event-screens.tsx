'use client';
import { lazy, type ComponentType } from 'react';
import type {
  ChatSheetSlotProps,
  ComposerSlotProps,
  EventPageSlotProps,
  InviteSlotProps,
  ManageSlotProps,
  MessageSlotProps,
} from './event-slots';
import type { EventScreen } from '@/lib/studio-route';
import { preloadableScreen } from '@/lib/preloadable-screen';
import { ComposerRow } from './composer-row';
import { loadCanvasActions, loadCenteredCanvas } from './screen-modules';

/**
 * One loader per slot. A workstream swaps its stand-in by changing only its own loader:
 * B → `EventPageSlot`, C → `ChatSheetSlot` and `ComposerSlot`, D → `ManageSlot`, `InviteSlot`, `MessageSlot`.
 */
const loadEventPage = preloadableScreen(() => import('@/components/event-page/host-event-page'));
const loadManage = preloadableScreen(() => import('./event-manage'));
const loadInvite = preloadableScreen(() => import('./event-invite'));
const loadMessage = preloadableScreen(() => import('./event-message'));
const loadManageRowTool = preloadableScreen(() => import('./manage-row-tool'));

export const EventPageSlot: ComponentType<EventPageSlotProps> = loadEventPage.Screen;
export const ManageSlot: ComponentType<ManageSlotProps> = loadManage.Screen;
export const InviteSlot: ComponentType<InviteSlotProps> = loadInvite.Screen;
export const MessageSlot: ComponentType<MessageSlotProps> = loadMessage.Screen;
export const ManageRowTool = loadManageRowTool.Screen;
export const ChatSheetSlot = lazy(() => import('./chat-sheet')) as ComponentType<ChatSheetSlotProps>;
export const ComposerSlot: ComponentType<ComposerSlotProps> = ComposerRow;

const SCREEN_LOADERS: Partial<Record<EventScreen, () => Promise<unknown>>> = {
  page: loadEventPage,
  manage: loadManage,
  invite: loadInvite,
  message: loadMessage,
  poster: () => Promise.all([loadCenteredCanvas(), loadCanvasActions()]),
};

/** Hover, focus and voice navigation warm the receiving slot so it never flashes a spinner. */
export function preloadEventScreen(screen: EventScreen, row?: string | null) {
  const loads: Promise<unknown>[] = [SCREEN_LOADERS[screen]?.() ?? Promise.resolve()];
  if (screen === 'manage' && row) loads.push(loadManageRowTool());
  return Promise.all(loads);
}
