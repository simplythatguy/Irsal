'use client';
import { useId, useState } from 'react';
import { LoaderCircle, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/client';
import {
  savedPinUpdateSchema,
  type SavedPin,
  type Team,
} from '@/lib/event-workspace';
import { ChoiceSelect } from './choice-select';

export function SavedPinEditor({
  pin,
  teams,
  onClose,
  onSaved,
}: {
  pin: SavedPin;
  teams: Team[];
  onClose: () => void;
  onSaved: (pin: SavedPin | null) => void;
}) {
  const nameId = useId();
  const [name, setName] = useState(pin.label);
  const [scope, setScope] = useState(pin.teamId ?? 'organization');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function commit(remove = false) {
    if (busy || (!remove && !name.trim())) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<SavedPin>(
        '/api/saved-pins/' + encodeURIComponent(pin.id),
        {
          method: remove ? 'DELETE' : 'PUT',
          body: JSON.stringify(
            remove
              ? { revision: pin.revision }
              : savedPinUpdateSchema.parse({
                  ...pin,
                  label: name.trim(),
                  teamId: scope === 'organization' ? null : scope,
                }),
          ),
        },
      );
      onSaved(remove ? null : result);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="calm-dialog">
        <DialogHeader>
          <DialogTitle>
            {confirmDelete ? 'Delete saved pin?' : 'Edit saved pin'}
          </DialogTitle>
          <DialogDescription>
            {confirmDelete
              ? `Remove “${pin.label}” from saved places. Existing post locations stay unchanged.`
              : pin.address.label}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void commit(confirmDelete);
          }}
        >
          {!confirmDelete && (
            <div className="studio-location-save-fields">
              <Label htmlFor={nameId}>Name</Label>
              <Input
                id={nameId}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={150}
                disabled={busy}
              />
              <Label htmlFor={nameId + '-scope'}>Save to</Label>
              <ChoiceSelect
                id={nameId + '-scope'}
                value={scope}
                onValueChange={setScope}
                disabled={busy}
                items={[
                  { value: 'organization', label: 'Organization' },
                  ...teams
                    .filter(
                      (team) => team.organizationId === pin.organizationId,
                    )
                    .map((team) => ({ value: team.id, label: team.name })),
                ]}
              />
              <Button
                type="button"
                variant="ghost"
                className="text-destructive justify-self-start"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={16} />
                Delete pin
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="studio-location-error">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                confirmDelete ? setConfirmDelete(false) : onClose()
              }
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={confirmDelete ? 'destructive' : 'default'}
              disabled={busy || (!confirmDelete && !name.trim())}
            >
              {busy && <LoaderCircle size={16} className="animate-spin" />}
              {confirmDelete ? 'Delete saved pin' : 'Save changes'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
