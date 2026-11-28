'use client';
import { Check } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

/*
 * Irsal saves two ways (docs/DESIGN-SYSTEM.md, "Saving"):
 * - Small personal edits save themselves when the field loses focus and show "Saved." in the
 *   title area: useSaveState + useAutosaveField + <SaveNote>.
 * - Edits with consequences keep one button that stays quiet until something changed:
 *   <SaveButton dirty>.
 */

export type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'failed'; message: string };

export type SaveController = {
  state: SaveState;
  /** Runs one save; resolves true when it succeeded. A newer save replaces an older one's result. */
  run: (save: () => Promise<unknown>) => Promise<boolean>;
  retry: () => void;
};

const SAVED_FOR_MS = 2400;

export function useSaveState(): SaveController {
  const [state, setState] = useState<SaveState>({ kind: 'idle' });
  const latest = useRef<{ id: number; save: () => Promise<unknown> } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = useCallback(async (save: () => Promise<unknown>) => {
    const id = (latest.current?.id ?? 0) + 1;
    latest.current = { id, save };
    window.clearTimeout(timer.current);
    setState({ kind: 'saving' });
    try {
      await save();
      if (latest.current?.id !== id) return true;
      setState({ kind: 'saved' });
      timer.current = window.setTimeout(() => setState({ kind: 'idle' }), SAVED_FOR_MS);
      return true;
    } catch (reason) {
      if (latest.current?.id === id)
        setState({ kind: 'failed', message: reason instanceof Error && reason.message ? reason.message : 'Could not save.' });
      return false;
    }
  }, []);
  const retry = useCallback(() => {
    if (latest.current) void run(latest.current.save);
  }, [run]);
  return { state, run, retry };
}

/**
 * A text field that saves itself on blur (and on Enter for single-line fields). It follows the
 * saved value while the host has not changed it, and keeps the host's draft when a save fails.
 */
export function useAutosaveField(
  saved: string,
  save: (next: string) => Promise<unknown>,
  controller: SaveController,
  { multiline = false, normalize = (next: string) => next.trim() }: { multiline?: boolean; normalize?: (next: string) => string } = {},
) {
  const [draft, setDraft] = useState(saved);
  const [base, setBase] = useState(saved);
  if (saved !== base) {
    setBase(saved);
    if (draft === base) setDraft(saved);
  }
  const commit = () => {
    const next = normalize(draft);
    if (next === normalize(saved)) return;
    void controller.run(() => save(next));
  };
  return {
    value: draft,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
    onBlur: commit,
    onKeyDown: multiline
      ? undefined
      : (event: { key: string; nativeEvent: { isComposing: boolean }; currentTarget: HTMLElement }) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
        },
  };
}

/** "Saved." beside the screen title for a moment after a save; a failure stays until retried. */
export function SaveNote({ state, onRetry }: { state: SaveState; onRetry?: () => void }) {
  return (
    <output className="ds-save-note" data-state={state.kind} aria-live="polite">
      {state.kind === 'saved' && (
        <>
          <Check size={14} aria-hidden="true" />
          Saved.
        </>
      )}
      {state.kind === 'failed' && (
        <>
          {state.message}
          {onRetry && (
            <button type="button" onClick={onRetry}>
              Retry
            </button>
          )}
        </>
      )}
    </output>
  );
}

/**
 * The one button for an edit with consequences. With nothing to save it is the shared unavailable
 * well every disabled primary uses, and it becomes the filled blue action at once when there is
 * an unsaved change.
 */
export function SaveButton({
  dirty,
  pending = false,
  disabled,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'variant'> & { dirty: boolean; pending?: boolean }) {
  return (
    <Button
      {...props}
      variant="default"
      disabled={disabled || pending || !dirty}
      data-dirty={dirty || undefined}
      aria-busy={pending || undefined}
    >
      {pending && <Spinner />}
      {children}
    </Button>
  );
}
