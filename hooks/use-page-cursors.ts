'use client';
import { useState } from 'react';

/** Seek positions for pages reached with Next; earlier pages reuse theirs. */
export function usePageCursors(scope: string) {
  const [cursors] = useState(() => new Map<string, string>());
  return {
    after: (page: number) => cursors.get(scope + '\n' + page) ?? '',
    remember(page: number, cursor: string | null | undefined) {
      if (!cursor) return;
      if (cursors.size >= 200) cursors.clear();
      cursors.set(scope + '\n' + (page + 1), cursor);
    },
  };
}
