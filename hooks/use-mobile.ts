import * as React from 'react';

const MOBILE_BREAKPOINT = 768;

export function useIsMobile(breakpoint = MOBILE_BREAKPOINT) {
  const subscribe = React.useCallback(
    (notify: () => void) => {
      const query = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    [breakpoint],
  );
  const snapshot = React.useCallback(
    () => window.matchMedia(`(max-width: ${breakpoint - 1}px)`).matches,
    [breakpoint],
  );
  return React.useSyncExternalStore(subscribe, snapshot, () => false);
}
