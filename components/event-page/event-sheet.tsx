'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/**
 * A native modal dialog. Children stay mounted while it is closed, so a
 * registration in progress keeps its exact retry state between openings.
 */
export function EventSheet({
  open,
  onClose,
  title,
  subtitle,
  label,
  size = 'large',
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** A second line under a large sheet's title, such as the event's date. */
  subtitle?: string;
  /** The dialog's name when it differs from the visible title (Register under the event's name). */
  label?: string;
  size?: 'large' | 'card';
  children: ReactNode;
  footer?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) {
      node.showModal();
      node.querySelector<HTMLElement>('.ep-sheet-body h2[tabindex="-1"]')?.focus();
    }
    if (!open && node.open) node.close();
  }, [open]);
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- Backdrop clicks close; the dialog closes on Escape natively.
    <dialog
      ref={dialog}
      className="ep-sheet"
      data-size={size}
      aria-label={label ?? title}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ep-sheet-surface">
        {size === 'large' ? (
          <header className="ep-sheet-head">
            <span />
            <h2>{title}</h2>
            <button type="button" className="ep-icon" aria-label="Close" title="Close" onClick={onClose}>
              <X size={18} />
            </button>
            {subtitle && <p suppressHydrationWarning>{subtitle}</p>}
          </header>
        ) : (
          <button type="button" className="ep-icon ep-sheet-close" aria-label="Close" title="Close" onClick={onClose}>
            <X size={18} />
          </button>
        )}
        <div className="ep-sheet-body">{children}</div>
        {footer && <footer className="ep-sheet-foot">{footer}</footer>}
      </div>
    </dialog>
  );
}

/** Decisions and results: a mark, a title, at most one line and one or two buttons. */
export function EventResultCard({
  tone,
  mark,
  title,
  line,
  poster,
  children,
}: {
  tone: 'confirmed' | 'waitlist' | 'action';
  mark: ReactNode;
  title: string;
  line?: string;
  /** The event's poster lifts above the title, with the mark as a badge on its corner. */
  poster?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="ep-result" data-tone={tone} data-poster={poster ? '' : undefined}>
      {poster ? (
        <span className="ep-result-art ds-poster-glow">
          {/* oxlint-disable-next-line next/no-img-element */}
          <img className="ds-poster-glow-light" src={poster} alt="" />
          {/* oxlint-disable-next-line next/no-img-element */}
          <img className="ep-result-poster" src={poster} alt="" />
          <span className="ep-result-mark" aria-hidden="true">
            {mark}
          </span>
        </span>
      ) : (
        <span className="ep-result-mark" aria-hidden="true">
          {mark}
        </span>
      )}
      <h2 tabIndex={-1} ref={(node) => node?.focus()}>
        {title}
      </h2>
      {line && <p>{line}</p>}
      <div className="ep-result-actions">{children}</div>
    </div>
  );
}
