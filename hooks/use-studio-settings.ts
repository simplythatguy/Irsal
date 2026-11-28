'use client';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
const KEY = 'irsal.studio-settings.v1';
const EVENT = 'irsal:studio-settings';
const DEFAULT = {
  guides: true,
  reduceMotion: false,
  theme: 'system' as 'light' | 'dark' | 'system',
};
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
export function useStudioSettings() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '');
  const settings = useMemo(() => {
    try {
      const saved = JSON.parse(raw);
      return {
        guides: saved.guides !== false,
        reduceMotion: saved.reduceMotion === true,
        theme: (['light', 'dark'].includes(saved.theme)
          ? saved.theme
          : 'system') as typeof DEFAULT.theme,
      };
    } catch {
      return DEFAULT;
    }
  }, [raw]);
  useEffect(() => {
    document.documentElement.dataset.reduceMotion = String(
      settings.reduceMotion,
    );
  }, [settings.reduceMotion]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const root = document.documentElement;
      const dark =
        settings.theme === 'dark' ||
        (settings.theme === 'system' && media.matches);
      if (root.classList.contains('dark') !== dark) {
        // Repaint the new theme at once rather than letting each control fade on its own timing.
        root.setAttribute('data-theme-switching', '');
        root.classList.toggle('dark', dark);
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            root.removeAttribute('data-theme-switching'),
          ),
        );
      }
      document.documentElement.style.colorScheme =
        settings.theme === 'system' ? 'light dark' : settings.theme;
    };
    apply();
    media.addEventListener('change', apply);
    return () => {
      media.removeEventListener('change', apply);
      document.documentElement.classList.remove('dark');
      document.documentElement.style.removeProperty('color-scheme');
    };
  }, [settings.theme]);
  function update(patch: Partial<typeof DEFAULT>) {
    fallback = JSON.stringify({ ...settings, ...patch });
    try {
      localStorage.setItem(KEY, fallback);
    } catch {
      /* This session still keeps the preference. */
    }
    window.dispatchEvent(new Event(EVENT));
  }
  return { settings, update };
}
