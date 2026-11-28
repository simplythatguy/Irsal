'use client';
import { ArrowDown, ArrowUp, Check, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { canvasesFor } from '@/lib/canvases';
import type { Campaign } from '@/lib/document';
import { manualShareGroups } from '@/lib/share-review';
import { aspectLabel } from '@/lib/social-designs';
import { ChoiceSelect } from './choice-select';
import { Poster } from './poster';

export function SharePosterDialog({
  campaign,
  open,
  onOpenChange,
  selected,
  multiple,
  maximum,
  groupId,
  onChange,
  onManageGroups,
}: {
  campaign: Campaign;
  open: boolean;
  onOpenChange: (value: boolean) => void;
  selected: string[];
  multiple: boolean;
  maximum: number;
  groupId?: string;
  onChange: (ids: string[], groupId?: string) => void;
  onManageGroups?: () => void;
}) {
  const posters = canvasesFor(campaign).filter((c) => c.document.layers.length);
  const groups = manualShareGroups(campaign);
  function move(index: number, offset: number) {
    const ids = [...selected];
    const to = index + offset;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    onChange(ids);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="share-poster-dialog">
        <DialogHeader>
          <DialogTitle>
            {multiple ? 'Choose carousel posters' : 'Choose a poster'}
          </DialogTitle>
        </DialogHeader>
        {multiple && (
          <div className="share-group-choices">
            {groups.length > 0 && (
              <ChoiceSelect
                aria-label="Saved carousel group"
                value={groupId ?? ''}
                onValueChange={(id) => {
                  const group = groups.find((g) => g.id === id);
                  if (group) onChange([...group.canvasIds], group.id);
                  else if (!id) onChange([...selected]);
                }}
                items={[
                  { value: '', label: 'Custom selection' },
                  ...groups.map((group) => ({
                    value: group.id,
                    label: group.name,
                  })),
                ]}
              />
            )}
            {onManageGroups && (
              <Button variant="ghost" onClick={onManageGroups}>
                <Layers size={16} />
                Manage groups
              </Button>
            )}
          </div>
        )}
        <div className="share-poster-grid">
          {posters.map((poster) => {
            const index = selected.indexOf(poster.id);
            return (
              <Button
                key={poster.id}
                variant="ghost"
                className="share-poster-choice"
                aria-pressed={index >= 0}
                disabled={multiple && index < 0 && selected.length >= maximum}
                onClick={() => {
                  onChange(
                    multiple
                      ? index < 0
                        ? [...selected, poster.id]
                        : selected.filter((id) => id !== poster.id)
                      : [poster.id],
                  );
                  if (!multiple) onOpenChange(false);
                }}
              >
                <span className="share-picker-poster">
                  <Poster document={poster.document} format={poster.format} />
                </span>
                <span>
                  {poster.name}
                  <small>{aspectLabel(poster)}</small>
                </span>
                {index >= 0 && (
                  <span className="share-choice-number">
                    {multiple ? index + 1 : <Check size={14} />}
                  </span>
                )}
              </Button>
            );
          })}
        </div>
        {multiple && selected.length > 0 && (
          <ol className="share-poster-order" aria-label="Posting order">
            {selected.map((id, index) => (
              <li key={id}>
                <span>
                  {index + 1}.{' '}
                  {posters.find((p) => p.id === id)?.name ??
                    'Unavailable poster'}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Move poster ${index + 1} earlier`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Move poster ${index + 1} later`}
                  disabled={index === selected.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={16} />
                </Button>
              </li>
            ))}
          </ol>
        )}
        <div className="share-dialog-actions">
          <Button
            onClick={() => onOpenChange(false)}
            disabled={
              selected.length < (multiple ? 2 : 1) || selected.length > maximum
            }
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
