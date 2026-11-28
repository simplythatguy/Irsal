import { LoadingIndicator } from '@/components/loading-indicator';

export function ReadPlaceholder({ label }: { label: string }) {
  return <LoadingIndicator className="studio-read-placeholder" label={label} />;
}
