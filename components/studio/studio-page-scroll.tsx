'use client';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useReadCache } from './read-cache';
export function StudioPageScroll({
  page,
  children,
  className = '',
  inert,
}: {
  page: string;
  children: ReactNode;
  className?: string;
  inert?: boolean;
}) {
  const cache = useReadCache();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current)
      ref.current.scrollTop = cache.peekState<number>('scroll:' + page) ?? 0;
  }, [cache, page]);
  return (
    <div
      ref={ref}
      inert={inert}
      className={'zen-page-scroll ' + className}
      onScroll={(event) =>
        cache.rememberState('scroll:' + page, event.currentTarget.scrollTop)
      }
    >
      {children}
    </div>
  );
}
