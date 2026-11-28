export function LoadingIndicator({
  label = 'Loading',
  page = false,
  className = '',
}: {
  label?: string;
  page?: boolean;
  className?: string;
}) {
  return (
    <output
      className={`loading-indicator${page ? ' loading-indicator-page' : ''} ${className}`.trim()}
      aria-label={label}
      data-loading-spinner=""
    >
      <span className="loading-spinner" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </output>
  );
}
