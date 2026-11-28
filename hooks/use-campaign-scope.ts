'use client';
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'irsal.campaign-scope.v1';
const CHANGE_EVENT = 'irsal:campaign-scope';
let memoryScope = '';

function snapshot() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? memoryScope;
  } catch {
    return memoryScope;
  }
}
function subscribe(notify: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) notify();
  };
  window.addEventListener(CHANGE_EVENT, notify);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, notify);
    window.removeEventListener('storage', storage);
  };
}
function selectCampaign(id: string | null) {
  // Visiting an unassigned design must not erase the last real campaign.
  if (!id) return;
  memoryScope = id;
  try {
    window.localStorage.setItem(STORAGE_KEY, memoryScope);
  } catch {
    // The selection still works for this session when storage is unavailable.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
export function useCampaignScope() {
  const value = useSyncExternalStore(subscribe, snapshot, () => '');
  return {
    campaignScope: value === 'unfiled' ? null : value || undefined,
    selectCampaign,
  };
}
