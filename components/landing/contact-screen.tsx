import { ArrowLeft, ArrowUpRight, Check, Copy } from 'lucide-react';
import { useState, type Ref } from 'react';
import Link from 'next/link';
import { LandingLink } from './landing-link';
import { Painting } from './rebuild/painting';
import styles from './contact-screen.module.css';

export function ContactScreen({
  ref,
  open,
}: {
  ref: Ref<HTMLElement>;
  open: boolean;
}) {
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  return (
    <main
      ref={ref}
      className={`landing-contact-page ${styles.page}`}
      data-open={open}
      inert={!open}
      tabIndex={-1}
      aria-labelledby="landing-contact-title"
    >
      <header className={styles.header}>
        <LandingLink href="/" className={styles.logo} aria-label="Irsal home">
          {/* oxlint-disable-next-line next/no-img-element */}
          <img src="/landing/irsal-mark.png" width={32} height={28} alt="" />
          <span>
            irsal<span className={styles.dot}>.</span>
          </span>
        </LandingLink>
        <nav className={styles.nav} aria-label="Main navigation">
          <Link href="/events" className={styles.events}>
            Explore events
          </Link>
        </nav>
        <LandingLink href="/" className={styles.back}>
          <ArrowLeft size={16} aria-hidden="true" />
          Back to home
        </LandingLink>
      </header>
      <section className={styles.section}>
        <div className={styles.copy}>
          <h1 id="landing-contact-title">Talk to the team</h1>
          <p className={styles.handoff}>
            Tell us about your event or ask about access to Irsal.
          </p>
          <div className={styles.email}>
            <span>Email</span>
            <div className={styles.address}>
              <a href="mailto:team@irsal.ai">
                <span>team@irsal.ai</span>
                <ArrowUpRight size={18} aria-hidden="true" />
              </a>
              <button
                type="button"
                className={styles.copyButton}
                aria-label="Copy email"
                title="Copy email"
                data-copied={copied}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText('team@irsal.ai');
                    setCopied(true);
                    setNotice('Email address copied.');
                  } catch {
                    setCopied(false);
                    setNotice(
                      'Could not copy. Select team@irsal.ai to copy the address.',
                    );
                  }
                }}
              >
                {copied ? (
                  <Check size={18} aria-hidden="true" />
                ) : (
                  <Copy size={18} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
          <output className={styles.notice} aria-live="polite">
            {notice}
          </output>
        </div>
        <div className={styles.panel}>
          <Painting
            name="trouville"
            className={styles.painting}
            sizes="(max-width: 900px) 100vw, 640px"
          />
        </div>
      </section>
    </main>
  );
}
