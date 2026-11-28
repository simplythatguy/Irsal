import type { KeyboardEvent } from 'react';

/** Roving keyboard navigation for the event workspace's stable tab strips. */
export function eventTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const buttons = [
    ...event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
      '[role="tab"]',
    ),
  ];
  const index = buttons.indexOf(event.currentTarget);
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) %
          buttons.length;
  buttons[next]?.focus();
  buttons[next]?.click();
}
