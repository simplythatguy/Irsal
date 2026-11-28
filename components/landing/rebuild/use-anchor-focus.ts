'use client';

import { useEffect, type RefObject } from 'react';

/**
 * In-page links and incoming hashes scroll to their section and move focus
 * there, so keyboard and screen-reader users continue from the destination.
 * Retained anchors are hidden markers, so their section receives focus.
 */
export function useAnchorFocus(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const page = element;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    function destination(hash: string) {
      let id = '';
      try {
        id = decodeURIComponent(hash.slice(1));
      } catch {
        return null;
      }
      if (!id || id === 'studio') return null;
      const target = document.getElementById(id);
      if (!target || !page.contains(target)) return null;
      return target.getAttribute('aria-hidden') === 'true'
        ? target.closest('section')
        : target;
    }

    function arrive(target: HTMLElement, smooth: boolean) {
      target.scrollIntoView({
        behavior: smooth && !reduced.matches ? 'smooth' : 'instant',
        block: 'start',
      });
      if (!target.hasAttribute('tabindex')) {
        target.setAttribute('tabindex', '-1');
        target.addEventListener(
          'blur',
          () => target.removeAttribute('tabindex'),
          { once: true },
        );
      }
      target.focus({ preventScroll: true });
    }

    function onClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest('a[href^="#"]');
      if (!(link instanceof HTMLAnchorElement)) return;
      const target = destination(link.hash);
      if (!target) return;
      event.preventDefault();
      if (link.hash !== window.location.hash)
        window.history.pushState(window.history.state, '', link.hash);
      arrive(target, true);
    }

    function onHashChange() {
      const target = destination(window.location.hash);
      if (target) arrive(target, false);
    }

    page.addEventListener('click', onClick);
    window.addEventListener('hashchange', onHashChange);
    onHashChange();
    return () => {
      page.removeEventListener('click', onClick);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [root]);
}
