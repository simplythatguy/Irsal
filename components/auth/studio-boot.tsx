import { LoadingIndicator } from '@/components/loading-indicator';

export function StudioBoot() {
  return (
    <div className="studio-boot" aria-busy="true">
      <LoadingIndicator label="Loading your page" />
    </div>
  );
}
