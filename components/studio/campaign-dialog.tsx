'use client';
import { useId, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { api } from '@/lib/client';
import type { CampaignGroup } from '@/lib/document';
import { toast } from '@/lib/notifications';
import { readBrandKit } from '@/lib/campaign-brand';
import { CampaignBrandFields } from './campaign-brand-fields';

export function CampaignDialog({
  group,
  onClose,
  onSaved,
}: {
  group: CampaignGroup | 'new';
  onClose: () => void;
  onSaved: (group: CampaignGroup) => void;
}) {
  const nameId = useId();
  const [name, setName] = useState(group === 'new' ? '' : group.name);
  const [brandBrief, setBrandBrief] = useState(
    group === 'new' ? '' : group.brandBrief,
  );
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [brandKit, setBrandKit] = useState(() =>
    readBrandKit(group === 'new' ? undefined : group.brandKit),
  );
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState<CampaignGroup | null>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy && !uploading) setOpen(value);
      }}
      onOpenChangeComplete={(value) => {
        if (!value) {
          if (saved) onSaved(saved);
          else onClose();
        }
      }}
    >
      <DialogContent className="calm-dialog campaign-dialog">
        <DialogHeader>
          <DialogTitle>
            {group === 'new' ? 'New organization' : 'Organization details'}
          </DialogTitle>
          <DialogDescription>
            Branding and defaults for your events.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim() || busy || uploading) return;
            setBusy(true);
            try {
              const result = await api<CampaignGroup>(
                group === 'new'
                  ? '/api/campaign-groups'
                  : '/api/campaign-groups/' + group.id,
                {
                  method: group === 'new' ? 'POST' : 'PUT',
                  body: JSON.stringify({
                    ...(group === 'new' ? {} : group),
                    name,
                    brandBrief,
                    brandKit,
                  }),
                },
              );
              setSaved(result);
              setOpen(false);
            } catch (error) {
              toast.error((error as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="campaign-form-body">
            <label className="field" htmlFor={nameId}>
              Organization name
              <Input
                id={nameId}
                value={name}
                maxLength={150}
                placeholder="e.g. Northstar"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field" htmlFor={nameId + '-brief'}>
              <span className="campaign-field-label">
                Creative direction{' '}
                <span className="optional-label">Optional</span>
              </span>
              <Textarea
                id={nameId + '-brief'}
                value={brandBrief}
                maxLength={3000}
                rows={4}
                placeholder="Your audience, brand colors, tone, or what should stay consistent…"
                onChange={(e) => setBrandBrief(e.target.value)}
              />
            </label>
            <CampaignBrandFields
              value={brandKit}
              onChange={setBrandKit}
              disabled={busy}
              onUploading={setUploading}
            />
          </div>
          <div className="dialog-actions">
            <Button
              type="button"
              variant="ghost"
              disabled={busy || uploading}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy || uploading || !name.trim()}>
              {busy ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : null}
              {group === 'new' ? 'Create organization' : 'Save changes'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
