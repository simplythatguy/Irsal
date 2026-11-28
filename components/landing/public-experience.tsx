'use client';

import { useCallback, useEffect, useRef, type MouseEvent } from 'react';
import { usePathname } from 'next/navigation';
import LandingPage from './rebuild/landing-page';
import { ContactScreen } from './contact-screen';
import { LandingNavigationContext } from './landing-link';
import { formatPageTitle, SITE_TITLE_DEFAULT } from '@/lib/home-route';

export default function PublicExperience() {
  const contact = usePathname() === '/contact';
  const home = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const returnPosition = useRef<{ x: number; y: number } | null>(null);
  const wasContact = useRef(false);

  useEffect(() => {
    let restoreFrame = 0;
    document.title = contact ? formatPageTitle('Contact') : SITE_TITLE_DEFAULT;
    if (contact) {
      screen.current?.focus({ preventScroll: true });
    } else if (wasContact.current) {
      const target =
        returnFocus.current ??
        home.current?.querySelector<HTMLElement>('.landing-nav-cta');
      const position = returnPosition.current;
      // Vinext schedules a fragment scroll/focus on the first popstate frame.
      // Restore the actual opener on the following frame, beneath the exit.
      restoreFrame = requestAnimationFrame(() => {
        restoreFrame = requestAnimationFrame(() => {
          if (position) {
            window.scrollTo({
              left: position.x,
              top: position.y,
              behavior: 'instant',
            });
          }
          target?.focus({ preventScroll: true });
        });
      });
    }
    wasContact.current = contact;
    return () => cancelAnimationFrame(restoreFrame);
  }, [contact]);

  const closeContact = useCallback(() => {
    if (!contact) return;
    // The history entry survives Back/Forward even if the router remounts
    // the contact screen; a component-local flag does not.
    if (window.history.state?.irsalContact) {
      window.history.back();
    } else {
      // A direct /contact visit has no home entry in this document yet.
      window.history.replaceState({ irsalPublic: true }, '');
      window.history.pushState({ irsalPublic: true }, '', '/');
    }
  }, [contact]);

  useEffect(() => {
    if (!contact) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeContact();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [contact, closeContact]);

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.currentTarget.target === '_blank'
    )
      return;

    const destination = new URL(event.currentTarget.href);
    if (destination.origin !== window.location.origin) return;

    if (destination.pathname === '/contact' && !contact) {
      event.preventDefault();
      returnFocus.current = event.currentTarget;
      returnPosition.current = { x: window.scrollX, y: window.scrollY };
      // Vinext preserves the mounted tree for native History API entries.
      // Claim home too, so Back/Forward retains its scroll and animations.
      window.history.replaceState({ irsalPublic: true }, '');
      window.history.pushState({ irsalContact: true }, '', '/contact');
    } else if (destination.pathname === '/' && contact) {
      event.preventDefault();
      closeContact();
    }
  }

  return (
    <LandingNavigationContext.Provider value={navigate}>
      <div className="landing-public-experience">
        <div ref={home} inert={contact}>
          <LandingPage />
        </div>
        <ContactScreen ref={screen} open={contact} />
      </div>
    </LandingNavigationContext.Provider>
  );
}
