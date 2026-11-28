'use client';

import { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  Link2,
} from 'lucide-react';
import { PosterImage } from './poster-image';
import { revealChoice } from './reveal-choice';
import { PlatformLogo, TipButton, cx } from './studio-demo-parts';
import { platforms, type DemoEvent, type PlatformId } from './studio-demo-data';
import base from './studio-demo.module.css';
import styles from './studio-demo-share.module.css';

const icon = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const;

/* Share: where the poster should go, then one post at a time to review.
   Nothing here sends; the review's actions only show what Studio offers. */
export function ShareScreen({
  event,
  selected,
  onSelect,
  onBack,
}: {
  event: DemoEvent;
  selected: PlatformId[];
  onSelect: (selected: PlatformId[]) => void;
  onBack: () => void;
}) {
  const [reviewing, setReviewing] = useState(false);
  const [post, setPost] = useState(0);
  const chosen = platforms.filter(({ id }) => selected.includes(id));
  const current = chosen[Math.min(post, chosen.length - 1)];

  return (
    <div className={styles.share} data-step={reviewing ? 'review' : 'choose'}>
      <div className={styles.stage}>
        <div className={cx(base.screenHead, styles.head)}>
          <TipButton
            label={reviewing ? 'Back' : 'Back to event'}
            className={cx(base.back, styles.back)}
            onClick={() => (reviewing ? setReviewing(false) : onBack())}
          >
            <ChevronLeft {...icon} />
          </TipButton>
          <h3>Share</h3>
          <span className={cx(base.quiet, base.small)} aria-hidden="true">
            Posts
          </span>
        </div>
        {!reviewing || !current ? (
          <div className={styles.choose}>
            <h4>Where should this go?</h4>
            <ul className={styles.platforms} aria-label="Choose where to share">
              {platforms.map(({ id, name }) => {
                const on = selected.includes(id);
                return (
                  <li key={id}>
                    <TipButton
                      label={name}
                      aria-pressed={on}
                      onFocus={(focus) => revealChoice(focus.currentTarget)}
                      onClick={() =>
                        onSelect(
                          on
                            ? selected.filter((item) => item !== id)
                            : [...selected, id],
                        )
                      }
                    >
                      <span className={styles.avatar}>
                        <PlatformLogo id={id} />
                      </span>
                      {on && (
                        <span className={styles.check} aria-hidden="true">
                          <Check size={12} strokeWidth={2.5} />
                        </span>
                      )}
                    </TipButton>
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              className={base.primary}
              aria-disabled={!chosen.length}
              onClick={() => {
                if (!chosen.length) return;
                setPost(0);
                setReviewing(true);
              }}
            >
              Continue
            </button>
          </div>
        ) : (
          <Review
            key={current.id}
            event={event}
            platform={current}
            index={Math.min(post, chosen.length - 1)}
            total={chosen.length}
            onPage={setPost}
          />
        )}
      </div>
    </div>
  );
}

/** Posts that turn the event link into one people can open get it added
 *  under the caption, counted in its budget; Instagram and TikTok say why not. */
const clickable: PlatformId[] = [
  'x',
  'linkedin',
  'whatsapp',
  'discord',
  'slack',
];
const linkNotes: Partial<Record<PlatformId, string>> = {
  instagram: 'Instagram captions can’t hold a clickable link.',
  tiktok: 'TikTok captions can’t hold a clickable link.',
};

function Review({
  event,
  platform,
  index,
  total,
  onPage,
}: {
  event: DemoEvent;
  platform: (typeof platforms)[number];
  index: number;
  total: number;
  onPage: (index: number) => void;
}) {
  const caption = platform.limit
    ? (event.captions[platform.id] ?? event.fallbackCaption)
    : '';
  const link = clickable.includes(platform.id) ? `${event.link}?via=` : null;
  const length = link
    ? caption.length + 2 + (platform.id === 'x' ? 23 : link.length + 16)
    : caption.length;
  return (
    <div className={styles.review}>
      <div className={styles.who}>
        <span className={styles.account}>
          <PlatformLogo id={platform.id} size={20} />
        </span>
        <p>
          <span className={styles.name}>{event.account}</span>
          <span className={styles.type}>
            {platform.name} · {platform.type}
          </span>
        </p>
        {total > 1 && (
          <fieldset className={styles.pager} aria-label="Posts">
            <TipButton
              label="Previous post"
              disabled={index === 0}
              onClick={() => onPage(index - 1)}
            >
              <ChevronLeft {...icon} />
            </TipButton>
            <output aria-live="polite">
              {index + 1} of {total}
            </output>
            <TipButton
              label="Next post"
              disabled={index === total - 1}
              onClick={() => onPage(index + 1)}
            >
              <ChevronRight {...icon} />
            </TipButton>
          </fieldset>
        )}
      </div>
      <article className={styles.card}>
        {caption && <p className={styles.caption}>{caption}</p>}
        {link ? (
          <p className={styles.link}>
            <Link2 size={14} strokeWidth={2} aria-hidden="true" />
            <span>{link}…</span>
          </p>
        ) : (
          linkNotes[platform.id] && (
            <p className={styles.link}>{linkNotes[platform.id]}</p>
          )
        )}
        <span className={styles.poster}>
          <PosterImage
            id={event.posters[0].artwork}
            sizes="(max-width: 699px) 200px, 240px"
          />
          <span className={styles.posterActions} aria-hidden="true">
            <span>
              <ArrowLeftRight {...icon} />
            </span>
            <span>
              <Download {...icon} />
            </span>
          </span>
        </span>
        {caption && (
          <div className={styles.footer} aria-hidden="true">
            <span>Rewrite</span>
            <span>Copy</span>
            <span className={styles.count}>
              {length} / {platform.limit}
            </span>
          </div>
        )}
      </article>
      <div className={styles.actions} aria-hidden="true">
        <span className={styles.skip}>Skip</span>
        <span className={styles.schedule}>
          <Clock3 size={20} strokeWidth={2} />
        </span>
        <span className={cx(base.primary, styles.send)}>Share</span>
      </div>
    </div>
  );
}
