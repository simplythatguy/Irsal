'use client';
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useSyncExternalStore,
} from 'react';
import {
  keybindFromEvent,
  readKeybinds,
  type StudioCommand,
  type StudioKeybinds,
} from '@/lib/studio-keybinds';
const KEY = 'irsal.keybinds.v1';
const EVENT = 'irsal:keybinds';
let fallback = '';
function snapshot() {
  try {
    return localStorage.getItem(KEY) ?? fallback;
  } catch {
    return fallback;
  }
}
function subscribe(notify: () => void) {
  window.addEventListener(EVENT, notify);
  window.addEventListener('storage', notify);
  return () => {
    window.removeEventListener(EVENT, notify);
    window.removeEventListener('storage', notify);
  };
}
export function useKeybindPreferences() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '');
  const bindings = useMemo(() => {
    try {
      return readKeybinds(JSON.parse(raw));
    } catch {
      return readKeybinds(null);
    }
  }, [raw]);
  function update(next: StudioKeybinds) {
    fallback = JSON.stringify(next);
    try {
      localStorage.setItem(KEY, fallback);
    } catch {
      /* Session preference remains usable. */
    }
    window.dispatchEvent(new Event(EVENT));
  }
  return { bindings, update };
}
export function useStudioKeybinds(onCommand: (command: StudioCommand) => void) {
  const { bindings } = useKeybindPreferences();
  const run = useEffectEvent(onCommand);
  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.key === 'Escape'
      )
        return;
      const combination = keybindFromEvent(event);
      const command = (
        Object.entries(bindings) as [StudioCommand, string][]
      ).find(([, key]) => key && key === combination)?.[0];
      if (!command) return;
      const target = event.target;
      // Search also opens while typing, as long as no menu or dialog owns the keys.
      if (
        target instanceof Element &&
        target.closest(
          command === 'search'
            ? '[role=menu],[role=listbox],[role=dialog]'
            : 'input,textarea,[contenteditable=true],[role=menu],[role=listbox],[role=dialog]',
        )
      )
        return;
      event.preventDefault();
      run(command);
    }
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [bindings]);
}
