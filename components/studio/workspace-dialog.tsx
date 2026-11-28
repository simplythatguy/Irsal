'use client';
import { useId, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

export type WorkspaceDialogAction = {
  kind: 'rename' | 'delete-design' | 'delete-campaign';
  id: string;
  name: string;
  draft?: boolean;
};
export function WorkspaceDialog({
  action,
  onClose,
  onConfirm,
}: {
  action: WorkspaceDialogAction;
  onClose: () => void;
  onConfirm: (value: string) => Promise<void>;
}) {
  const nameId = useId();
  const [name, setName] = useState(action.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(true);
  const rename = action.kind === 'rename';
  const title = rename
    ? 'Rename event'
    : action.kind === 'delete-campaign'
      ? 'Delete organization?'
      : action.draft
        ? 'Discard draft?'
        : 'Delete event?';
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) setOpen(value);
      }}
      onOpenChangeComplete={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent className="studio-dialog workspace-action-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {rename
              ? 'Give this event a name you’ll recognize.'
              : action.kind === 'delete-campaign'
                ? `“${action.name}” and every event inside it will be permanently deleted, including posters and conversations. This can’t be undone.`
                : `“${action.name}”, its posters, conversation and version history will be permanently deleted.`}
          </DialogDescription>
        </DialogHeader>
        <form
          aria-busy={busy}
          onSubmit={(event) => {
            event.preventDefault();
            if (busy) return;
            setError('');
            setBusy(true);
            void onConfirm(name.trim())
              .then(() => setOpen(false))
              .catch((error) => setError(error.message))
              .finally(() => setBusy(false));
          }}
        >
          {rename && (
            <label className="field" htmlFor={nameId}>
              Event name
              <Input
                id={nameId}
                value={name}
                maxLength={150}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
          )}
          {error && (
            <p className="workspace-action-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={rename ? 'default' : 'destructive'}
              className={rename ? undefined : 'confirm-destructive'}
              disabled={busy || (rename && !name.trim())}
            >
              {busy && <LoaderCircle size={15} className="animate-spin" />}
              {rename
                ? 'Save name'
                : action.draft
                  ? 'Discard draft'
                  : action.kind === 'delete-campaign'
                    ? 'Delete organization'
                    : 'Delete event'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
