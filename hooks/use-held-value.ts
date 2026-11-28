import { useState } from 'react';

/** The latest non-null value, held after it clears, so a closing dialog keeps showing what it
 * closed on while it animates out instead of emptying or switching titles mid-exit. `session`
 * counts openings: key an editor by it so every reopening starts from fresh state. */
export function useHeldValue<T>(value: T | null | undefined) {
  const open = value != null;
  const [state, setState] = useState({ held: value, session: 0, open });
  const session = open && !state.open ? state.session + 1 : state.session;
  if (open !== state.open || (open && value !== state.held))
    setState({ held: open ? value : state.held, session, open });
  return { value: open ? value : state.held, session };
}
