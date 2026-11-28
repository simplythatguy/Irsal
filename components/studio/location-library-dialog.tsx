'use client';
import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import type { Team } from '@/lib/event-workspace';
import { LocationPicker, type StudioLocation } from './location-picker';
import { useCachedRead } from '@/hooks/use-cached-read';
import { EventReadState } from './event-product-ui';

export function LocationLibraryDialog({
  organizationId,
  organizationName,
  teamId,
  teams,
  onClose,
}: {
  organizationId: string;
  organizationName: string;
  teamId?: string | null;
  teams: Team[];
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="studio-location-library">
        <DialogHeader>
          <DialogTitle>Saved places</DialogTitle>
          <DialogDescription>
            {teams.find((team) => team.id === teamId)?.name ?? organizationName}
          </DialogDescription>
        </DialogHeader>
        <SavedPlaces
          organizationId={organizationId}
          teamId={teamId}
          teams={teams}
        />
      </DialogContent>
    </Dialog>
  );
}

export function SavedPlaces({
  organizationId,
  teamId,
  teams,
}: {
  organizationId: string;
  teamId?: string | null;
  teams: Team[];
}) {
  const [location, setLocation] = useState<StudioLocation | null>(null);
  const maps = useCachedRead<{ available: boolean }>('/api/maps/config');
  if (!maps.data)
    return <EventReadState busy={maps.busy} error={maps.error} hasData={false} retry={() => void maps.load(true)} />;
  if (!maps.data.available)
    return <output className="event-management-note">Saved places are unavailable because Maps is not configured.</output>;
  return (
    <LocationPicker
      organizationId={organizationId}
      teamId={teamId}
      teams={teams}
      value={location}
      onChange={setLocation}
    />
  );
}
