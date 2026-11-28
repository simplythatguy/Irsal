import styles from './success-check.module.css';

/**
 * Irsal's one success mark: a blue disc that springs in, then a white check that draws on from
 * its short stroke to its long one. `animate={false}` shows the finished mark, as reduced motion does.
 */
export function SuccessCheck({
  size,
  animate = true,
  label,
  className,
}: {
  size: number;
  animate?: boolean;
  /** Names the mark for assistive technology; without it the mark is decorative. */
  label?: string;
  className?: string;
}) {
  return (
    <svg
      data-slot="success-check"
      data-animate={animate || undefined}
      className={className ? `${styles.check} ${className}` : styles.check}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <circle className={styles.disc} cx="24" cy="24" r="24" />
      <path className={styles.mark} d="M14 24.5 20.75 31.25 34 17" pathLength={1} />
    </svg>
  );
}
