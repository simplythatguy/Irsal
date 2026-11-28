'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

/** Single click retains navigation; double click or F2 edits in place. */
export function EditableTitle({
  value,
  label,
  onCommit,
  onClick,
  className,
  prefix,
  suffix,
  maxLength = 100,
  tabIndex,
  disabled = false,
}: {
  value: string;
  label: string;
  onCommit: (value: string) => void;
  onClick?: () => void;
  className?: string;
  prefix?: ReactNode;
  suffix?: ReactNode;
  maxLength?: number;
  tabIndex?: number;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const cancelled = useRef(false);
  const restoreButtonFocus = useRef(false);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(clickTimer.current), []);
  useLayoutEffect(() => {
    const field = input.current;
    if (editing && field) {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }
  }, [editing]);
  useLayoutEffect(() => {
    if (!editing && restoreButtonFocus.current) {
      restoreButtonFocus.current = false;
      button.current?.focus();
    }
  }, [editing]);
  function start() {
    clearTimeout(clickTimer.current);
    if (disabled) return;
    cancelled.current = false;
    setDraft(value);
    setEditing(true);
  }
  function finish(restoreFocus = false) {
    if (!cancelled.current && draft.trim() && draft.trim() !== value)
      onCommit(draft.trim());
    cancelled.current = true;
    restoreButtonFocus.current = restoreFocus;
    setEditing(false);
  }
  const content = (
    <>
      {prefix}
      <strong className="editable-title-text">
        {editing ? (
          <>
            <span className="editable-title-measure" aria-hidden="true">
              {draft || '\u00a0'}
            </span>
            <input
              ref={input}
              className="editable-title-input"
              aria-label={label}
              value={draft}
              maxLength={maxLength}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={() => finish()}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  finish(true);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelled.current = true;
                  finish(true);
                }
              }}
            />
          </>
        ) : (
          value
        )}
      </strong>
      {suffix}
    </>
  );
  return editing ? (
    <span
      className={'editable-title ' + (className ?? '')}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {content}
    </span>
  ) : (
    <button
      ref={button}
      type="button"
      className={'editable-title ' + (className ?? '')}
      title={disabled ? undefined : 'Double-click to rename · F2'}
      aria-keyshortcuts={disabled ? undefined : onClick ? 'F2' : 'Enter F2'}
      tabIndex={tabIndex}
      onClick={() => {
        // Let a double click rename before a single click moves the board.
        if (onClick) {
          clearTimeout(clickTimer.current);
          clickTimer.current = setTimeout(onClick, 350);
        }
      }}
      onDoubleClick={disabled ? undefined : start}
      onKeyDown={(event) => {
        if (
          !disabled &&
          (event.key === 'F2' || (event.key === 'Enter' && !onClick))
        ) {
          event.preventDefault();
          event.stopPropagation();
          start();
        }
      }}
    >
      {content}
    </button>
  );
}
