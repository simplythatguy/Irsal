'use client';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { MessagesSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * The host composer row: Conversation at its left, then today's composer. It floats over the
 * screen's scroll area and publishes its height as --studio-composer-h, so every scroll area
 * reserves that height and content passes behind a short fade instead of being cut.
 */
export function ComposerRow({ composer, onConversation, unread }: { composer: ReactNode; onConversation?: () => void; unread?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    const workspace = row?.parentElement;
    if (!row || !workspace) return;
    const publish = () => workspace.style.setProperty('--studio-composer-h', Math.ceil(row.getBoundingClientRect().height) + 'px');
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(row);
    return () => {
      observer.disconnect();
      workspace.style.removeProperty('--studio-composer-h');
    };
  }, []);
  return (
    <div ref={ref} className="studio-composer-row">
      {onConversation && (
        <Button
          variant="ghost"
          size="icon"
          className="studio-conversation-button"
          aria-label={unread ? 'Conversation, new reply' : 'Conversation'}
          title="Conversation"
          onClick={onConversation}
        >
          <MessagesSquare size={19} aria-hidden="true" />
          {unread && <span className="studio-unread-dot" aria-hidden="true" />}
        </Button>
      )}
      <div className="studio-composer-field">{composer}</div>
    </div>
  );
}
