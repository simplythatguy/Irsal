'use client';

import { useEffect, useState } from 'react';

/** Follow the visible screen when a mobile keyboard resizes or pans the page. */
export function useStudioViewport() {
  const [shell, setShell] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = shell;
    const viewport = window.visualViewport;
    if (!node || !viewport) return;
    const mobile = matchMedia('(max-width: 1023px), (pointer: coarse)');
    const root = document.documentElement;
    let restingHeight = window.innerHeight;
    let width = window.innerWidth;
    let frame = 0;
    const clear = () => {
      for (const target of [node, root]) {
        target.style.removeProperty('--studio-viewport-height');
        target.style.removeProperty('--studio-viewport-top');
      }
      node.removeAttribute('data-keyboard-open');
    };
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Leave browser magnification alone; it is separate from the keyboard.
        if (!mobile.matches || viewport.scale !== 1) {
          clear();
          return;
        }
        const editing = document.activeElement?.matches(
          'input, textarea, [contenteditable="true"]',
        );
        if (window.innerWidth !== width || !editing) {
          restingHeight = window.innerHeight;
          width = window.innerWidth;
        }
        for (const target of [node, root]) {
          target.style.setProperty(
            '--studio-viewport-height',
            `${viewport.height}px`,
          );
          target.style.setProperty(
            '--studio-viewport-top',
            `${viewport.offsetTop}px`,
          );
        }
        node.toggleAttribute(
          'data-keyboard-open',
          !!editing &&
            Math.max(restingHeight, window.innerHeight) - viewport.height > 140,
        );
      });
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    mobile.addEventListener('change', update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
      mobile.removeEventListener('change', update);
      clear();
    };
  }, [shell]);
  return setShell;
}
