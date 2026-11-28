'use client';

import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** Native modal focus/inert behavior keeps the public page's startup small. */
export function LandingDialog({
  open,
  title,
  description,
  closeLabel,
  className,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  closeLabel: string;
  className: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const element = dialog.current;
    if (open && !element?.open) element?.showModal();
    else if (!open && element?.open) element.close();
  }, [open]);
  return (
    // Backdrop clicks supplement native Escape/onCancel and the focusable close button.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      className={'landing-dialog ' + className}
      aria-labelledby={id + '-title'}
      aria-describedby={description ? id + '-description' : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          onClose();
      }}
    >
      <div className="landing-dialog-heading">
        <h2 id={id + '-title'}>{title}</h2>
        <button
          type="button"
          className="landing-dialog-close"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <X size={21} />
        </button>
      </div>
      {description && <p id={id + '-description'}>{description}</p>}
      {children}
    </dialog>
  );
}
