/** A motion token's current value in milliseconds: 0 under reduced motion (the system setting or
 * Settings → Appearance), so scripted motion lands on its final state like CSS motion does. */
export function motionMs(token: `--ds-dur-${string}`, fallback = 0) {
  if (typeof window === 'undefined') return 0;
  if (document.documentElement.dataset.reduceMotion === 'true') return 0;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
  const ms = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(token));
  return Number.isFinite(ms) ? ms : fallback;
}

/** A motion easing token's curve, for the Web Animations API. */
export function motionEase(token: `--ds-ease${string}`) {
  if (typeof window === 'undefined') return 'ease-out';
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim() || 'ease-out';
}
