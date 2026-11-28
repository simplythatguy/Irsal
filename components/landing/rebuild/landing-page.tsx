'use client';

import {
  lazy,
  Suspense,
  useRef,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { ArrowRight, Lock } from 'lucide-react';
import Link from 'next/link';
import { LandingLink } from '../landing-link';
import { GitHubLink, IRSAL_GITHUB_URL } from '../github-link';
import { PosterImage } from './poster-image';
import type { PosterId } from './posters';
import { Painting, type PaintingName } from './painting';
import { StudioDemo } from './studio-demo';
import { AssistantScene } from './assistant-voice';
import { useAnchorFocus } from './use-anchor-focus';
import './landing-font.css';
import styles from './landing.module.css';

/* The pictures below the hero load after the page, which keeps them out of
   the Studio entry's startup bundle; each panel's painting shows meanwhile. */
type Pictures = typeof import('./story-visuals');
function deferred<P extends object>(
  pick: (module: Pictures) => ComponentType<P>,
) {
  const Picture = lazy(() =>
    import('./story-visuals').then((module) => ({ default: pick(module) })),
  );
  return function Deferred(props: P) {
    return (
      <Suspense fallback={null}>
        <Picture {...props} />
      </Suspense>
    );
  };
}
const BudgetCard = deferred((module) => module.BudgetCard);
const CheckInScene = deferred((module) => module.CheckInScene);
const CreateScene = deferred((module) => module.CreateScene);
const EntranceMap = deferred((module) => module.EntranceMap);
const ResultsCard = deferred((module) => module.ResultsCard);
const RsvpPhone = deferred((module) => module.RsvpPhone);
const ShareFanout = deferred((module) => module.ShareFanout);

const strip: PosterId[] = [
  'coffee',
  'gala',
  'esports',
  'hackathon-sunday',
  'charity-run',
  'speaker-series',
];

/** Retained public anchors from earlier compositions. */
function Anchors({ ids = [] }: { ids?: string[] }) {
  return ids.map((id) => (
    <span key={id} id={id} className={styles.anchor} aria-hidden="true" />
  ));
}

function Feature({
  id,
  title,
  text,
  painting,
  flip = false,
  tall = false,
  anchors,
  children,
}: {
  id: string;
  title: string;
  text: string;
  painting?: PaintingName;
  flip?: boolean;
  /** Below 1024px the panel is taller, for a picture that needs the room. */
  tall?: boolean;
  anchors?: string[];
  children: ReactNode;
}) {
  return (
    <section
      className={styles.feature}
      id={id}
      aria-labelledby={`${id}-title`}
      data-flip={flip || undefined}
      data-tall={tall || undefined}
    >
      <Anchors ids={anchors} />
      <div className={styles.featureText}>
        <div className={styles.statement}>
          <h2 id={`${id}-title`}>{title}</h2>
          <p>{text}</p>
        </div>
      </div>
      <div className={styles.media}>
        {painting && <Painting name={painting} className={styles.painting} />}
        {children}
      </div>
    </section>
  );
}

function Tile({
  id,
  title,
  text,
  anchors,
  painting,
  wide = false,
  tall = false,
  fit = false,
  children,
}: {
  id: string;
  title: string;
  text: string;
  anchors?: string[];
  painting?: PaintingName;
  wide?: boolean;
  /** Stacks taller when narrow, so it takes a full row in two columns. */
  tall?: boolean;
  /** On phones the tile grows to its whole card instead of cropping it. */
  fit?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={styles.tile}
      id={id}
      aria-labelledby={`${id}-title`}
      data-wide={wide || undefined}
      data-tall={tall || undefined}
      data-fit={fit || undefined}
    >
      <Anchors ids={anchors} />
      <h3 id={`${id}-title`}>{title}</h3>
      <p>{text}</p>
      <div className={styles.tileMedia}>
        {painting && (
          <Painting
            name={painting}
            className={styles.painting}
            sizes="(max-width: 700px) 100vw, 640px"
          />
        )}
        {children}
      </div>
    </section>
  );
}

function place(y: string, w: string): CSSProperties {
  return { '--y': y, '--w': w } as CSSProperties;
}

export default function RebuiltLandingPage() {
  const root = useRef<HTMLElement>(null);
  useAnchorFocus(root);
  return (
    <main ref={root} className={styles.page} id="top" data-landing-refresh>
      <a href="#how-it-works" className={styles.skip}>
        Skip to content
      </a>
      <header className={styles.header}>
        <LandingLink
          href="#top"
          className={styles.logo}
          aria-label="Irsal home"
        >
          {/* oxlint-disable-next-line next/no-img-element */}
          <img src="/landing/irsal-mark.png" width={32} height={28} alt="" />
          <span>
            irsal<span className={styles.logoDot}>.</span>
          </span>
        </LandingLink>
        <nav className={styles.nav} aria-label="Main navigation">
          <Link href="/events">Explore events</Link>
        </nav>
        <div className={styles.headerActions}>
          <GitHubLink />
          <LandingLink
            href="/contact"
            className={`${styles.primary} landing-nav-cta`}
          >
            Talk to the team
          </LandingLink>
        </div>
      </header>

      <section className={styles.hero} aria-labelledby="irsal-hero-title">
        <h1 id="irsal-hero-title">
          Irsal plans, designs and promotes your events, then runs the door.
        </h1>
        <div className={styles.heroActions}>
          <LandingLink href="/contact" className={styles.primary}>
            Talk to the team
            <ArrowRight size={17} aria-hidden="true" />
          </LandingLink>
          <Link href="/events" className={styles.secondary}>
            Explore events
          </Link>
        </div>
        <div className={styles.stage} id="try">
          <Painting
            name="seine"
            className={styles.painting}
            eager
            sizes="(max-width: 1340px) 100vw, 1300px"
          />
          <div className={styles.window} data-hero-window>
            <div className={styles.windowBar} aria-hidden="true">
              <span>
                <Lock size={11} strokeWidth={2} />
                irsal.ai
              </span>
            </div>
            <StudioDemo
              eagerPoster
              label="Try Irsal Studio with the example event Welcome Back Night. Changes stay on this page."
            />
          </div>
        </div>
        <p className={styles.stageHint}>Click around. Nothing here is saved.</p>
      </section>

      <section className={styles.strip} aria-labelledby="irsal-strip-title">
        <p id="irsal-strip-title">Every event gets its own look.</p>
        <ul>
          {strip.map((id) => (
            <li key={id}>
              <PosterImage id={id} sizes="(max-width: 700px) 31vw, 210px" />
            </li>
          ))}
        </ul>
      </section>

      <div className={styles.features} id="how-it-works">
        <Feature
          id="assistant"
          title="Just say what you need"
          text="Talk or type. Irsal makes the poster, drafts the posts and checks the guest list, and asks before anything goes public."
          painting="plenty"
          tall
        >
          <AssistantScene
            className={styles.placed}
            style={place('5%', 'min(720px, 86%)')}
            toggleClassName={styles.loopToggle}
          />
        </Feature>

        <Feature
          id="journey-plan"
          title="Every task on one board"
          text="From booking the venue to setting up the welcome table. Drag a card when it’s done."
          painting="arques"
          flip
          tall
        >
          <div
            className={`${styles.placed} ${styles.window} ${styles.planWindow}`}
            style={place('6%', 'max(86%, 640px)')}
          >
            <StudioDemo
              chrome={false}
              initialScreen="plan"
              label="Example task board for Welcome Back Night. Changes stay on this page."
            />
          </div>
        </Feature>

        <Feature
          id="work"
          title="Describe it, get the poster"
          text="One sentence becomes a finished poster. Ask for changes in plain words, or a new size for every app."
          painting="wheat"
          tall
          anchors={['feature-creative', 'journey-sizes', 'feature-formats']}
        >
          <CreateScene
            className={styles.placed}
            style={place('5%', 'min(720px, 86%)')}
            toggleClassName={styles.loopToggle}
          />
        </Feature>

        <Feature
          id="results"
          title="All your posts, drafted at once"
          text="Pick your accounts once. Each post gets the right size and its own caption. Check each one, then share or schedule it."
          painting="trouville"
          flip
          anchors={['feature-captions', 'feature-publishing']}
        >
          <ShareFanout className={styles.placed} style={place('10%', '86%')} />
        </Feature>
      </div>

      <section className={styles.summary} aria-labelledby="irsal-summary-title">
        <h2 id="irsal-summary-title">
          The whole event, from the first RSVP to the last guest.
        </h2>
        <div className={styles.grid}>
          <Tile
            id="journey-budget"
            fit
            title="Know what’s paid and due"
            text="Costs sit next to the plan."
            painting="arques"
          >
            <BudgetCard />
          </Tile>
          <Tile
            id="journey-guests"
            title="One RSVP page, one guest list"
            text="Every reply lands in one list, with a waitlist when you need it."
            painting="winter"
            anchors={['feature-registrations']}
          >
            <RsvpPhone />
          </Tile>
          <Tile
            id="journey-arrive"
            title="Pin the exact door"
            text="Guests get directions to the side entrance, not the middle of the block."
            painting="plenty"
          >
            <EntranceMap />
          </Tile>
          <Tile
            id="journey-door"
            title="Check guests in from your phone"
            text="Scan a ticket, check the name, let them in."
            painting="trouville"
            wide
            tall
          >
            <CheckInScene toggleClassName={styles.loopToggle} />
          </Tile>
          <Tile
            id="journey-learn"
            title="See what actually worked"
            text="How each post did and who showed up, side by side."
            painting="seine"
            wide
            anchors={['feature-insights']}
          >
            <ResultsCard />
          </Tile>
        </div>
      </section>

      <section className={styles.closing} aria-labelledby="irsal-contact-title">
        <h2 id="irsal-contact-title">Your next event, minus the headache.</h2>
        <LandingLink href="/contact" className={styles.primary}>
          Talk to the team
          <ArrowRight size={17} aria-hidden="true" />
        </LandingLink>
        <p>Studio access is by invitation for now.</p>
      </section>
      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <LandingLink
            href="#top"
            className={styles.logo}
            aria-label="Irsal home"
          >
            <span>
              irsal<span className={styles.logoDot}>.</span>
            </span>
          </LandingLink>
          <nav aria-label="Footer">
            <Link href="/events">Explore events</Link>
            <LandingLink href="/contact">Contact</LandingLink>
            <a
              href={IRSAL_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub
            </a>
          </nav>
          <small>© 2026 Irsal</small>
        </div>
      </footer>
    </main>
  );
}
