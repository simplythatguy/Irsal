import { Fragment } from 'react';

/**
 * A "Wednesday 4 November · 1:14 AM" line that wraps only between its parts, never inside one.
 * The separator travels with the part after it, so a wrapped line never ends on a dangling "·".
 */
export function DateText({ children }: { children: string }) {
  return children.split(' · ').map((part, index) => (
    <Fragment key={index}>
      {index > 0 && ' '}
      <span style={{ whiteSpace: 'nowrap' }}>{index > 0 ? '· ' + part : part}</span>
    </Fragment>
  ));
}
