'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { ReadCache } from '@/lib/read-cache';
import {
  isPrivateImage,
  type SessionImages,
  type SessionImageSnapshot,
} from '@/lib/session-images';

const CacheContext = createContext<ReadCache | null>(null);

export function StudioReadCache({ children }: { children: ReactNode }) {
  const [cache] = useState(() => new ReadCache());
  useEffect(() => () => cache.clear(), [cache]);
  return (
    <CacheContext.Provider value={cache}>{children}</CacheContext.Provider>
  );
}

const emptySubscribe = () => () => {};
const idleImage: SessionImageSnapshot = { status: 'idle' };
const unavailableImage: SessionImageSnapshot = { status: 'error' };
const noImage = () => idleImage;

export function useSessionImageState(source?: string) {
  const cache = useContext(CacheContext);
  const images = cache?.images;
  const privateSource = isPrivateImage(source) ? source : undefined;
  const retained = useRef<{ source: string; images: SessionImages } | null>(
    null,
  );
  const snapshot = useSyncExternalStore(
    images?.subscribe ?? emptySubscribe,
    () =>
      privateSource && images ? images.snapshot(privateSource) : idleImage,
    noImage,
  );
  useEffect(() => {
    if (!privateSource || !images) return;
    const scope = { source: privateSource, images };
    retained.current = scope;
    const release = images.retain(privateSource);
    return () => {
      if (retained.current === scope) retained.current = null;
      release();
    };
  }, [privateSource, images]);
  const retry = useCallback(() => {
    if (
      privateSource &&
      images &&
      retained.current?.source === privateSource &&
      retained.current.images === images
    )
      return images.retry(privateSource);
    return Promise.resolve();
  }, [privateSource, images]);
  const state: SessionImageSnapshot = privateSource
    ? images
      ? snapshot
      : unavailableImage
    : { status: source ? 'ready' : 'idle', url: source };
  return { ...state, retry: privateSource && images ? retry : undefined };
}

export function useSessionImage(source?: string) {
  return useSessionImageState(source).url;
}

export function useReadCache() {
  const cache = useContext(CacheContext);
  if (!cache) throw new Error('Studio reads require an authenticated session.');
  return cache;
}
