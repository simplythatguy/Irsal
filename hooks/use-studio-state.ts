'use client';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { useReadCache } from '@/components/studio/read-cache';

/** UI state is private to this authenticated Studio, never browser storage. */
export function useStudioState<T>(
  key: string,
  initial: T | (() => T),
): [T, Dispatch<SetStateAction<T>>] {
  const cache = useReadCache();
  const read = () =>
    cache.peekState<T>('view:' + key) ??
    (typeof initial === 'function' ? (initial as () => T)() : initial);
  const [state, setState] = useState(() => ({ key, value: read() }));
  let current = state;
  if (state.key !== key) {
    current = { key, value: read() };
    setState(current);
  }
  const update: Dispatch<SetStateAction<T>> = (next) =>
    setState((previous) => {
      const value = previous.key === key ? previous.value : read();
      const result =
        typeof next === 'function' ? (next as (previous: T) => T)(value) : next;
      cache.rememberState('view:' + key, result);
      return { key, value: result };
    });
  return [current.value, update];
}
