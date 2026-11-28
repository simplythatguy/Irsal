export const STUDIO_COMMANDS = [
  { id: 'search', label: 'Search', shortcut: 'Mod+K' },
  { id: 'new-event', label: 'New event', shortcut: 'Mod+Shift+O' },
  { id: 'chat', label: 'Open Chat', shortcut: 'Alt+1' },
  { id: 'design', label: 'Open Poster', shortcut: 'Alt+2' },
  { id: 'publish', label: 'Open Share', shortcut: 'Alt+3' },
  { id: 'analytics', label: 'Open Posts', shortcut: 'Alt+4' },
  { id: 'settings', label: 'Open Settings', shortcut: 'Alt+6' },
  { id: 'composer', label: 'Focus message', shortcut: 'Mod+J' },
  {
    id: 'previous-poster',
    label: 'Previous poster',
    shortcut: 'Alt+ArrowLeft',
  },
  { id: 'next-poster', label: 'Next poster', shortcut: 'Alt+ArrowRight' },
  { id: 'undo', label: 'Undo', shortcut: 'Mod+Z' },
  { id: 'redo', label: 'Redo', shortcut: 'Mod+Shift+Z' },
] as const;
export type StudioCommand = (typeof STUDIO_COMMANDS)[number]['id'];
export type StudioKeybinds = Record<StudioCommand, string>;
export const defaultKeybinds = Object.fromEntries(
  STUDIO_COMMANDS.map((item) => [item.id, item.shortcut]),
) as StudioKeybinds;
export function readKeybinds(value: unknown): StudioKeybinds {
  if (!value || typeof value !== 'object') return { ...defaultKeybinds };
  const input = value as Record<string, unknown>;
  return Object.fromEntries(
    STUDIO_COMMANDS.map(({ id }) => [
      id,
      typeof input[id] === 'string' && input[id].length <= 80
        ? input[id]
        : defaultKeybinds[id],
    ]),
  ) as StudioKeybinds;
}
export function keybindFromEvent(
  event: Pick<
    KeyboardEvent,
    'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
  >,
) {
  if (
    ['Meta', 'Control', 'Shift', 'Alt', 'Dead', 'Unidentified'].includes(
      event.key,
    )
  )
    return '';
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key;
  return [
    event.metaKey || event.ctrlKey ? 'Mod' : '',
    event.altKey ? 'Alt' : '',
    event.shiftKey ? 'Shift' : '',
    key,
  ]
    .filter(Boolean)
    .join('+');
}
export function keybindConflict(
  bindings: StudioKeybinds,
  command: StudioCommand,
  shortcut: string,
) {
  return shortcut
    ? STUDIO_COMMANDS.find(
        (item) => item.id !== command && bindings[item.id] === shortcut,
      )?.label
    : undefined;
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
/** "Mod+K" reads "⌘K" on Apple devices and "Ctrl+K" elsewhere. */
export function keybindLabel(shortcut: string, mac = isMac()) {
  return mac
    ? shortcut.replace(/\bMod\+/, '⌘').replace(/\bAlt\+/, '⌥').replace(/\bShift\+/, '⇧')
    : shortcut.replace(/\bMod\b/, 'Ctrl');
}
/** The same keybind in aria-keyshortcuts form. */
export function keybindAria(shortcut: string, mac = isMac()) {
  return shortcut.replace(/\bMod\b/, mac ? 'Meta' : 'Control');
}
