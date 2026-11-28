import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function CampaignWelcome({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="campaign-welcome-content">
      <h1>Create an organization</h1>
      <p>Events belong to an organization.</p>
      <Button className="campaign-welcome-create" onClick={onCreate}>
        <Plus size={16} />
        Create organization
      </Button>
    </div>
  );
}
