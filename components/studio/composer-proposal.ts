'use client';

const PROPOSE = 'irsal:propose-in-composer';

/**
 * Puts a suggested request in the event composer and focuses it. Like the Chat sheet's starters it
 * never sends: the organizer reads it and presses Send. An existing draft is kept.
 */
export function proposeInComposer(text: string) {
  window.dispatchEvent(new CustomEvent<string>(PROPOSE, { detail: text }));
}

export function onComposerProposal(listener: (text: string) => void) {
  const handle = (event: Event) => listener((event as CustomEvent<string>).detail);
  window.addEventListener(PROPOSE, handle);
  return () => window.removeEventListener(PROPOSE, handle);
}
