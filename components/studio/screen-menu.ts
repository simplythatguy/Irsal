'use client';
import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * An action a screen adds to the phone header's More menu, so a phone shows one More. A
 * `checked` item is a toggle; `items` makes a submenu (its own onSelect is never called).
 */
export type ScreenMenuItem = {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  checked?: boolean;
  items?: ScreenMenuItem[];
};

const NONE: ScreenMenuItem[] = [];
let current = NONE;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const publish = (items: ScreenMenuItem[]) => {
  current = items;
  listeners.forEach((listener) => listener());
};

/** The open screen's items, read by the header. */
export function useScreenMenuItems() {
  return useSyncExternalStore(subscribe, () => current, () => NONE);
}

/**
 * Lends `items` to the header's More while the screen is mounted and `enabled`. The header
 * re-renders the screen, so items publish only when their labels or disabled states change
 * and each `onSelect` calls the screen's latest handler.
 */
export function useScreenMenu(items: ScreenMenuItem[], enabled: boolean) {
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  });
  const signature = enabled ? JSON.stringify(items, ['label', 'disabled', 'checked', 'items']) : '';
  useEffect(() => {
    if (!signature) return;
    const lend = (items: ScreenMenuItem[], find: (index: number) => ScreenMenuItem | undefined): ScreenMenuItem[] =>
      items.map((item, index) => ({
        label: item.label,
        disabled: item.disabled,
        checked: item.checked,
        items: item.items && lend(item.items, (child) => find(index)?.items?.[child]),
        onSelect: () => find(index)?.onSelect(),
      }));
    const published = lend(latest.current, (index) => latest.current[index]);
    publish(published);
    return () => {
      if (current === published) publish(NONE);
    };
  }, [signature]);
}
