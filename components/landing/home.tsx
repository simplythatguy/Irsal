'use client';

import { lazy, Suspense, useLayoutEffect, useSyncExternalStore } from 'react';
import { isStudioLocation } from '@/lib/home-route';
import { loadStudioModule } from '@/lib/studio-entry';
import PublicExperience from './public-experience';
import { StudioBoot } from '@/components/auth/studio-boot';

const StudioAccess = lazy(() => {
  const access = import('@/components/auth/studio-access');
  // Start the authenticated shell's public code with the entry, without making
  // the signed-out form wait for that larger module graph.
  void loadStudioModule().catch(() => {});
  return access;
});

function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify);
  window.addEventListener('popstate', notify);
  return () => {
    window.removeEventListener('hashchange', notify);
    window.removeEventListener('popstate', notify);
  };
}

function snapshot() {
  return isStudioLocation(window.location.hash, window.location.search);
}

export default function HomeExperience() {
  const studio = useSyncExternalStore(subscribe, snapshot, () => false);

  useLayoutEffect(() => {
    document.documentElement.toggleAttribute(
      'data-irsal-studio-route',
      isStudioLocation(window.location.hash, window.location.search),
    );
  }, [studio]);

  if (!studio)
    return (
      <>
        {/* The nonce-bearing head script selects this before hydration. */}
        <div className="studio-route-placeholder">
          <StudioBoot />
        </div>
        <PublicExperience />
      </>
    );

  return (
    <Suspense fallback={<StudioBoot />}>
      <StudioAccess />
    </Suspense>
  );
}
