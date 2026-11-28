'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide-react';
import { CreativeImage } from '../creative-image';
import { artworks, type ArtworkId } from '../showcase';
import styles from './landing-rebuild.module.css';

const posters: ArtworkId[] = [
  'roller',
  'open-mic',
  'stargazing',
  'makers',
  'basketball',
  'supper',
];

export function PosterGallery({
  onPreview,
}: {
  onPreview: (id: ArtworkId) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  function updateEdges() {
    const element = track.current;
    if (!element) return;
    const start = element.scrollLeft <= 2;
    const end =
      element.scrollLeft + element.clientWidth >= element.scrollWidth - 2;
    setEdges((previous) =>
      previous.start === start && previous.end === end
        ? previous
        : { start, end },
    );
  }

  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function browse(direction: number) {
    const element = track.current;
    if (!element) return;
    const width =
      element.firstElementChild?.getBoundingClientRect().width ??
      element.clientWidth;
    element.scrollBy({
      left: (width + 24) * direction,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }

  return (
    <section
      id="work"
      className={styles.gallery}
      aria-labelledby="irsal-gallery-title"
      data-reveal
    >
      <div className={styles.galleryHeading}>
        <div>
          <h2 id="irsal-gallery-title">
            Whatever brings
            <br />
            your people together.
          </h2>
          <p>
            Posters made with Irsal. As different as the events behind them.
          </p>
        </div>
        <div className={styles.galleryControls}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Previous posters"
            disabled={edges.start}
            onClick={() => browse(-1)}
          >
            <ArrowLeft size={21} />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Next posters"
            disabled={edges.end}
            onClick={() => browse(1)}
          >
            <ArrowRight size={21} />
          </button>
        </div>
      </div>
      <div ref={track} className={styles.posterTrack} onScroll={updateEdges}>
        {posters.map((id) => (
          <button
            key={id}
            type="button"
            className={styles.posterItem}
            onClick={() => onPreview(id)}
            aria-label={`View ${artworks[id].title} poster · ${artworks[id].category}`}
          >
            <div className={styles.posterImage}>
              <CreativeImage id={id} sizes="(max-width: 767px) 76vw, 320px" />
            </div>
            <span className={styles.posterLabel}>
              <span>{artworks[id].category}</span>
              <ArrowUpRight size={18} aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
