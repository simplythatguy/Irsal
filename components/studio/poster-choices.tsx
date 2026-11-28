'use client';
import { useState } from 'react';
import { Check } from 'lucide-react';
import type { DesignCanvas } from '@/lib/document';
import { Poster } from './poster';

export type PosterChoiceCandidate = { id: string; canvas?: DesignCanvas };

/**
 * Fresh posters side by side in equal frames, each with one Use this. A frame whose poster is still
 * being made breathes quietly in its place, so the row keeps its size while the posters arrive.
 */
export function PosterChoices({
  candidates,
  chosenId,
  making,
  onChoose,
  onOpen,
  wrap,
  name,
  framed,
}: {
  candidates: PosterChoiceCandidate[];
  chosenId?: string;
  /** Posters without a canvas are still on their way; otherwise they are left out. */
  making: boolean;
  onChoose: (id: string) => void;
  onOpen?: (id: string) => void;
  /** Four posters take two rows in a narrow column instead of shrinking into one. */
  wrap?: boolean;
  /** The event's name, set quietly in a frame whose poster is on its way. */
  name?: string;
  /** In the poster's own frame: two side by side where both stay legible, otherwise one at a time
   * with a page indicator. */
  framed?: boolean;
}) {
  const [page, setPage] = useState(0);
  const shown = candidates.filter((candidate) => candidate.canvas || making);
  if (!shown.length) return null;
  const total = candidates.length;
  const list = (
    <ul
      className="poster-choices"
      data-count={shown.length}
      data-wrap={wrap || undefined}
      aria-label={`${total} posters to choose from`}
      onScroll={
        framed
          ? (event) => {
              const track = event.currentTarget;
              const slide = track.firstElementChild?.getBoundingClientRect().width ?? track.clientWidth;
              setPage(Math.round(track.scrollLeft / Math.max(1, slide)));
            }
          : undefined
      }
    >
      {shown.map((candidate, index) => {
        const label = `Poster ${index + 1} of ${total}`;
        const { canvas } = candidate;
        if (!canvas)
          return (
            <li key={candidate.id} className="poster-choice" data-state="making">
              <span className="poster-choice-art">
                {name && (
                  <span className="poster-choice-name" aria-hidden="true">
                    {name}
                  </span>
                )}
                <span className="sr-only">Making {label.toLowerCase()}</span>
              </span>
              {/* Holds Use this's place so the row does not grow when the poster arrives. */}
              <span className="poster-choice-use" data-reserve aria-hidden="true" />
            </li>
          );
        const chosen = candidate.id === chosenId;
        const art = <Poster document={canvas.document} format={canvas.format} idPrefix={'choice-' + candidate.id} />;
        return (
          <li key={candidate.id} className="poster-choice" data-state="ready" data-chosen={chosen || undefined}>
            {onOpen ? (
              <button type="button" className="poster-choice-art" aria-label={'Open ' + label} title={'Open ' + label} onClick={() => onOpen(candidate.id)}>
                {art}
              </button>
            ) : (
              <span className="poster-choice-art">{art}</span>
            )}
            {chosen ? (
              <span className="poster-choice-chosen">
                <Check size={16} strokeWidth={2.4} aria-hidden="true" />
                Event poster
              </span>
            ) : (
              <button type="button" className="poster-choice-use" aria-label={'Use ' + label.toLowerCase()} onClick={() => onChoose(candidate.id)}>
                Use this
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
  if (!framed) return list;
  return (
    <div className="poster-choices-frame" data-count={shown.length}>
      {list}
      <div className="poster-choices-pages" aria-hidden="true">
        {shown.map((candidate, index) => (
          <span key={candidate.id} data-current={index === page || undefined} />
        ))}
      </div>
    </div>
  );
}
