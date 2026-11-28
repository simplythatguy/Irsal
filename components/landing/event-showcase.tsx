'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide-react';
import { CreativeImage } from './creative-image';
import { artworks, galleryArtworks, type ArtworkId } from './showcase';

export function EventShowcase({
  onPreview,
}: {
  onPreview: (id: ArtworkId) => void;
}) {
  const root = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const onSelect = (event: Event) =>
      setActive((event as CustomEvent<number>).detail);
    element.addEventListener('gallery-active', onSelect);
    return () => element.removeEventListener('gallery-active', onSelect);
  }, []);
  function select(index: number) {
    const bounded = Math.max(0, Math.min(galleryArtworks.length - 1, index));
    const element = root.current;
    if (element?.dataset.pinned === 'true') {
      // The scroll controller switches posters after the image is decoded.
      element.dispatchEvent(
        new CustomEvent('gallery-select', { detail: bounded }),
      );
      return;
    }
    setActive(bounded);
    const rail = element?.querySelector<HTMLElement>('.landing-gallery-track');
    const item = rail?.children[bounded] as HTMLElement | undefined;
    if (rail && item)
      rail.scrollTo({
        left:
          item.offsetLeft - (rail.firstElementChild as HTMLElement).offsetLeft,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
  }
  return (
    <section
      ref={root}
      className="landing-gallery"
      id="work"
      data-surface="light"
      aria-labelledby="landing-gallery-title"
    >
      <div className="landing-gallery-intro">
        <h2 id="landing-gallery-title">
          For your next <em>anything.</em>
        </h2>
        <p>
          Real creatives made with Irsal.
          <br />
          Game nights to sold-out gatherings.
        </p>
      </div>
      <div className="landing-gallery-stage">
        <div className="landing-gallery-track">
          {galleryArtworks.map((id, index) => {
            const artwork = artworks[id];
            const words = artwork.category.split(' ');
            const last = words.pop();
            return (
              <article
                className={`landing-gallery-item${index === active ? ' is-active' : ''}`}
                key={id}
                data-gallery-index={index}
              >
                <h3>
                  <button
                    type="button"
                    className="landing-gallery-label"
                    onClick={() => select(index)}
                    aria-pressed={index === active}
                    aria-label={`Show ${artwork.category}`}
                  >
                    <span>
                      {words.join(' ')} <em>{last}</em>
                    </span>
                  </button>
                </h3>
                <button
                  type="button"
                  className="landing-gallery-image"
                  onClick={() => onPreview(id)}
                  aria-label={`View ${artwork.title} creative`}
                >
                  <CreativeImage
                    id={id}
                    sizes="(max-width: 767px) 78vw, (max-width: 1199px) 42vw, 55vh"
                  />
                  <span className="landing-gallery-caption">
                    {artwork.title} <ArrowUpRight size={17} />
                  </span>
                </button>
              </article>
            );
          })}
        </div>
        <div className="landing-gallery-cursor" aria-hidden="true">
          <span>
            Take a<br />
            <em>closer look</em>
          </span>
          <ArrowUpRight size={19} />
        </div>
        <div className="landing-gallery-controls">
          <span>
            {String(active + 1).padStart(2, '0')} /{' '}
            {String(galleryArtworks.length).padStart(2, '0')}
          </span>
          <p>
            Scroll to explore <ArrowRight size={14} />
          </p>
          <div>
            <button
              type="button"
              onClick={() => select(active - 1)}
              disabled={active === 0}
              aria-label="Previous event"
            >
              <ArrowLeft size={20} />
            </button>
            <button
              type="button"
              onClick={() => select(active + 1)}
              disabled={active === galleryArtworks.length - 1}
              aria-label="Next event"
            >
              <ArrowRight size={20} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
