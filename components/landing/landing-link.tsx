'use client';

import {
  createContext,
  useContext,
  type ComponentProps,
  type MouseEvent,
} from 'react';

export const LandingNavigationContext = createContext<
  ((event: MouseEvent<HTMLAnchorElement>) => void) | undefined
>(undefined);

/** Real links retain new-tab and no-JavaScript navigation. */
export function LandingLink({
  href,
  children,
  onClick,
  ...props
}: ComponentProps<'a'>) {
  const navigate = useContext(LandingNavigationContext);
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        navigate?.(event);
      }}
    >
      {children}
    </a>
  );
}
