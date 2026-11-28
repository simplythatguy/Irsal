'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUpRight, Check, MessageCircle } from 'lucide-react';
import { CreativeImage } from '../creative-image';
import type { ArtworkId } from '../showcase';
import styles from './landing-rebuild.module.css';

const stages = [
  {
    label: 'Plan',
    title: 'Give your idea a place to grow.',
    description:
      'Bring the checklist, budget and run of show together. Turn a good idea into an event you can actually run.',
    items: ['Event details and notes', 'Tasks, timings and budget'],
    assistance:
      'Explore ideas with your AI, then build the plan in your event workspace.',
    visualTitle: 'The Slow Morning',
    visualText: 'A coffee meetup. A reason to get together.',
  },
  {
    label: 'Create',
    title: 'Make the first impression count.',
    description:
      'Tell your AI what you have in mind. Create a complete poster, refine it together, and make the sizes you need.',
    items: ['Complete poster designs', 'New ideas and additional formats'],
    assistance: 'Keep the conversation going as your artwork takes shape.',
    visualTitle: 'One idea. Every format.',
    visualText: 'Portrait, square and story artwork for the same event.',
  },
  {
    label: 'Promote',
    title: 'Get the word out, together.',
    description:
      'Pair the artwork with captions for your connected accounts. Review each post, then publish or schedule it from Irsal.',
    items: [
      'Captions for each destination',
      'Reviewed publishing and scheduling',
    ],
    assistance: 'Ask your AI to prepare the copy. You choose what goes live.',
    visualTitle: 'Ready for its audience.',
    visualText: 'The artwork and the words stay with your event.',
  },
  {
    label: 'Welcome',
    title: 'Know who’s coming.',
    description:
      'Share a public RSVP page and keep registrations, waitlists and your private guest list in one place.',
    items: ['A reviewed public invitation', 'Sign-ups, capacity and waitlists'],
    assistance:
      'Ask for help with invitation wording, then review your page in Guests.',
    visualTitle: 'An invitation worth opening.',
    visualText: 'The same event identity, from the poster to the RSVP page.',
  },
  {
    label: 'Host',
    title: 'Be there for your guests.',
    description:
      'Keep your run of show close, check people in, and review supported messages when someone needs a hand.',
    items: [
      'Guest check-in and event timings',
      'Inbox conversations and reviewed replies',
    ],
    assistance:
      'Bring a guest’s question to your AI for help writing a useful response.',
    visualTitle: 'Make room for the moment.',
    visualText: 'The preparation comes together when people arrive.',
  },
  {
    label: 'Learn',
    title: 'Take the good ideas forward.',
    description:
      'Look back at sign-ups, recorded check-ins and available post metrics. Keep the notes that make your next event better.',
    items: [
      'Registration and check-in records',
      'Supported post performance insights',
    ],
    assistance:
      'Explore available post insights with your AI and decide what to try next.',
    visualTitle: 'The next one starts here.',
    visualText: 'Keep the creative work and context for what comes next.',
  },
] as const;

const legacyStages: Record<string, number> = {
  'feature-creative': 1,
  'feature-formats': 1,
  'feature-captions': 2,
  'feature-publishing': 2,
  'feature-registrations': 3,
  'feature-insights': 5,
  results: 0,
};

export function EventJourney({
  onPreview,
}: {
  onPreview: (id: ArtworkId) => void;
}) {
  const [active, setActive] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const stage = stages[active];

  useEffect(() => {
    const selectAnchor = () => {
      const index = legacyStages[window.location.hash.slice(1)];
      if (index !== undefined) setActive(index);
    };
    selectAnchor();
    window.addEventListener('hashchange', selectAnchor);
    return () => window.removeEventListener('hashchange', selectAnchor);
  }, []);

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % stages.length;
    else if (event.key === 'ArrowLeft')
      next = (index + stages.length - 1) % stages.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = stages.length - 1;
    else return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus({ preventScroll: true });
    tabs.current[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  return (
    <section
      id="how-it-works"
      className={styles.journey}
      aria-labelledby="irsal-journey-title"
      data-reveal
    >
      <div className={styles.legacyAnchors} aria-hidden="true">
        {Object.keys(legacyStages).map((anchor) => (
          <span key={anchor} id={anchor} />
        ))}
      </div>
      <div className={styles.sectionIntro}>
        <h2 id="irsal-journey-title">
          From “what if”
          <br />
          to “see you there”.
        </h2>
        <p>One workspace for everything it takes to bring people together.</p>
      </div>
      <div
        className={styles.stageTabs}
        role="tablist"
        aria-label="The event journey"
      >
        {stages.map((item, index) => (
          <button
            key={item.label}
            ref={(element) => {
              tabs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`journey-tab-${index}`}
            aria-controls="journey-panel"
            aria-selected={active === index}
            tabIndex={active === index ? 0 : -1}
            onClick={() => setActive(index)}
            onKeyDown={(event) => move(event, index)}
          >
            <span className={styles.stageNumber}>0{index + 1}</span>
            {item.label}
          </button>
        ))}
      </div>
      <div
        id="journey-panel"
        className={styles.journeyPanel}
        role="tabpanel"
        aria-labelledby={`journey-tab-${active}`}
        tabIndex={0}
      >
        <div className={styles.journeyCopy} key={stage.label}>
          <h3>{stage.title}</h3>
          <p>{stage.description}</p>
          <ul>
            {stage.items.map((item) => (
              <li key={item}>
                <Check size={16} aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
          <div className={styles.journeyHelp}>
            <MessageCircle size={20} aria-hidden="true" />
            <p>{stage.assistance}</p>
          </div>
          <a href="#assistant" className={styles.textLink}>
            Meet your AI <ArrowUpRight size={17} aria-hidden="true" />
          </a>
        </div>
        <div className={styles.journeyVisual} data-stage={stage.label}>
          <div className={styles.eventArt} key={stage.label}>
            {stage.label === 'Create' ? (
              <div className={styles.formatComposition}>
                <CreativeImage
                  id="coffee"
                  format="square"
                  sizes="(max-width: 767px) 38vw, 170px"
                />
                <CreativeImage
                  id="coffee"
                  format="story"
                  sizes="(max-width: 767px) 28vw, 140px"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onPreview('coffee')}
                aria-label="View The Slow Morning poster"
              >
                <CreativeImage
                  id="coffee"
                  sizes="(max-width: 767px) 52vw, 240px"
                />
              </button>
            )}
          </div>
          <div className={styles.visualCaption}>
            <strong>{stage.visualTitle}</strong>
            <p>{stage.visualText}</p>
            <span>Example event</span>
          </div>
        </div>
      </div>
    </section>
  );
}
