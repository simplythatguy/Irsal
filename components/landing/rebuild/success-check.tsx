import styles from './success-check.module.css';

/**
 * The check-in success mark: a brand-blue disc that springs in with a small
 * overshoot, then a white check drawn from its short stroke to its long one,
 * after Apple's checkmark.circle.fill Draw On. Studio's check-in success state
 * uses the same geometry and timing; keep the two identical. Reduced motion
 * shows the finished mark.
 */
export function SuccessCheck({
  size = 56,
  play = true,
  className,
}: {
  size?: number;
  /** Restarting the motion: remount with a new key, or toggle this off and on. */
  play?: boolean;
  className?: string;
}) {
  return (
    <svg
      className={`${styles.check} ${className ?? ''}`}
      data-play={play || undefined}
      width={size}
      height={size}
      viewBox="0 0 52 52"
      aria-hidden="true"
    >
      <circle className={styles.disc} cx="26" cy="26" r="26" />
      <path
        className={styles.tick}
        d="M15.5 27 L22.5 34 L37 19.5"
        pathLength={1}
      />
    </svg>
  );
}
