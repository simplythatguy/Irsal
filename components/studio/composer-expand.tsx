'use client';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Expand for a one-line composer pill (docs/STUDIO-UI.md → Composer). The pill keeps one line
 * while typing; once the message no longer fits it, Expand opens the tall composer. The field's
 * container carries `data-overflow` and `data-expanded`, which the shared CSS reads.
 */
function settle(node: HTMLTextAreaElement) {
  node.parentElement?.toggleAttribute('data-overflow', node.scrollHeight > node.clientHeight + 1);
  // Writing at the end keeps the line being written in view.
  if (node.selectionEnd === node.value.length) node.scrollTop = node.scrollHeight;
}

export function useComposerExpand(value: string) {
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  if (expanded && !value) setExpanded(false);
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    settle(node);
  }, [value, expanded]);
  const ref = useCallback((node: HTMLTextAreaElement | null) => {
    field.current = node;
    if (!node) return;
    settle(node);
    const observer = new ResizeObserver(() => settle(node));
    observer.observe(node);
    return () => {
      observer.disconnect();
      field.current = null;
    };
  }, []);
  // Sending empties the field, which returns the composer to its pill.
  const open = expanded && !!value;
  return {
    ref,
    focus: () => field.current?.focus(),
    expanded: open,
    button: (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="composer-expand"
        aria-label={open ? 'Collapse message' : 'Expand message'}
        title={open ? 'Collapse message' : 'Expand message'}
        hidden={!value}
        onClick={() => setExpanded(!open)}
      >
        {open ? <Minimize2 size={17} aria-hidden="true" /> : <Maximize2 size={17} aria-hidden="true" />}
      </Button>
    ),
  };
}
