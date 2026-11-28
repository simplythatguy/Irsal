import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { LandingLink } from './landing-link';

export function LandingNavigation({ contact = false }: { contact?: boolean }) {
  return (
    <header className="landing-nav">
      <LandingLink
        href={contact ? '/' : '#top'}
        className="landing-logo"
        aria-label="Irsal home"
      >
        {/* Static brand asset; preserve the existing Irsal wordmark. */}
        {/* oxlint-disable-next-line next/no-img-element */}
        <img src="/landing/irsal-mark.png" width={28} height={28} alt="" />
        <span className="landing-wordmark">
          irsal<span>.</span>
        </span>
      </LandingLink>
      <nav aria-label="Main navigation">
        <Link
          href="/events"
          className="landing-nav-section landing-events-link"
          aria-label="Explore events"
        >
          Events
        </Link>
        {!contact && (
          <>
            <a href="#how-it-works" className="landing-nav-section">
              Features
            </a>
            <a href="#work" className="landing-nav-section">
              Posters
            </a>
          </>
        )}
        <LandingLink
          className={
            contact
              ? 'landing-nav-cta landing-secondary-link'
              : 'landing-nav-cta landing-primary-link'
          }
          href={contact ? '/' : '/contact'}
        >
          {contact && <ArrowLeft size={16} />}
          {contact ? 'Back to home' : 'Talk to the team'}
        </LandingLink>
      </nav>
    </header>
  );
}
