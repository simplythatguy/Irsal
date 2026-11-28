'use client';
import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Layers,
  LoaderCircle,
  Plus,
  X,
} from 'lucide-react';
import type { Campaign } from '@/lib/document';
import { canvasesFor } from '@/lib/canvases';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Poster } from './poster';

type Props = {
  campaign: Campaign;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (update: (campaign: Campaign) => Campaign) => void;
  onSave: () => Promise<unknown>;
};
export function CarouselGroupsDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="calm-dialog carousel-groups-dialog">
        <DialogHeader>
          <DialogTitle>Carousel groups</DialogTitle>
        </DialogHeader>
        {props.open && <GroupEditor key={props.campaign.id} {...props} />}
      </DialogContent>
    </Dialog>
  );
}
function GroupEditor({ campaign, onChange, onSave, onOpenChange }: Props) {
  const canvases = canvasesFor(campaign).filter(
    (canvas) => canvas.document.layers.length,
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [order, setOrder] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function move(id: string, direction: number) {
    setOrder((current) => {
      const next = [...current];
      const from = next.indexOf(id);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= next.length) return current;
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  }
  async function persist(remove = false) {
    if (busy || (!remove && (!name.trim() || order.length < 2))) return;
    setBusy(true);
    setError('');
    const id = selectedId ?? crypto.randomUUID();
    try {
      onChange((current) => {
        if (current.id !== campaign.id)
          throw new Error('The event changed. Reopen its carousel groups.');
        const groups = (current.carouselGroups ?? []).filter(
          (group) => group.id !== id,
        );
        if (!remove) {
          if (
            selectedId &&
            !(current.carouselGroups ?? []).some(
              (group) => group.id === selectedId,
            )
          )
            throw new Error('This carousel group is no longer available.');
          if (name.trim().length > 100)
            throw new Error('Keep the group name under 101 characters.');
          if (groups.length >= 12)
            throw new Error('Keep up to 12 carousel groups in this event.');
          if (
            order.length < 2 ||
            order.length > 12 ||
            new Set(order).size !== order.length
          )
            throw new Error('Choose between 2 and 12 different posters.');
          const available = canvasesFor(current).filter(
            (canvas) => canvas.document.layers.length,
          );
          if (order.some((id) => !available.some((canvas) => canvas.id === id)))
            throw new Error(
              'A selected poster changed. Reopen the group before saving.',
            );
        }
        return {
          ...current,
          carouselGroups: remove
            ? groups
            : [...groups, { id, name: name.trim(), canvasIds: order }],
        };
      });
      await onSave();
      if (remove) {
        setSelectedId(null);
        setName('');
        setOrder([]);
      } else {
        setSelectedId(id);
        onOpenChange(false);
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const sorted = [
    ...order
      .map((id) => canvases.find((canvas) => canvas.id === id))
      .filter((canvas) => !!canvas),
    ...canvases.filter((canvas) => !order.includes(canvas.id)),
  ];
  return (
    <div className="carousel-group-editor">
      <div className="carousel-group-list">
        {(campaign.carouselGroups ?? []).map((group) => (
          <Button
            key={group.id}
            variant="outline"
            size="sm"
            aria-pressed={selectedId === group.id}
            disabled={busy}
            onClick={() => {
              setSelectedId(group.id);
              setName(group.name);
              setOrder([...group.canvasIds]);
              setError('');
            }}
          >
            <Layers />
            {group.name}
          </Button>
        ))}
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            setSelectedId(null);
            setName('');
            setOrder([]);
            setError('');
          }}
        >
          <Plus />
          New group
        </Button>
      </div>
      {!selectedId && (campaign.carouselGroups?.length ?? 0) >= 12 && (
        <p className="carousel-group-hint">
          This event has 12 carousel groups. Select a group to edit or ungroup
          it.
        </p>
      )}
      <Label htmlFor="carousel-group-name">Group name</Label>
      <Input
        id="carousel-group-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={100}
        placeholder="Event highlights"
        disabled={busy}
      />
      <ol
        className="carousel-poster-list"
        aria-label="Posters in carousel order"
      >
        {sorted.map((canvas) => {
          const index = order.indexOf(canvas.id);
          return (
            <li key={canvas.id} data-selected={index >= 0 || undefined}>
              <Checkbox
                id={'group-poster-' + canvas.id}
                checked={index >= 0}
                disabled={busy || (index < 0 && order.length >= 12)}
                onCheckedChange={(checked) => {
                  if (
                    checked &&
                    !order.includes(canvas.id) &&
                    order.length >= 12
                  ) {
                    setError('Choose up to 12 posters in one carousel.');
                    return;
                  }
                  setOrder((current) =>
                    checked
                      ? current.includes(canvas.id) || current.length >= 12
                        ? current
                        : [...current, canvas.id]
                      : current.filter((id) => id !== canvas.id),
                  );
                }}
              />
              <div className="carousel-poster-preview">
                <Poster document={canvas.document} format={canvas.format} />
              </div>
              <label htmlFor={'group-poster-' + canvas.id}>
                {canvas.name}
                {index >= 0 && <small>Slide {index + 1}</small>}
              </label>
              {index >= 0 && (
                <div className="carousel-poster-order">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={'Move ' + canvas.name + ' earlier'}
                    disabled={busy || index === 0}
                    onClick={() => move(canvas.id, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={'Move ' + canvas.name + ' later'}
                    disabled={busy || index === order.length - 1}
                    onClick={() => move(canvas.id, 1)}
                  >
                    <ArrowDown />
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {canvases.length < 2 && (
        <p className="carousel-group-hint">
          Create at least two posters to group them.
        </p>
      )}
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        {selectedId && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => void persist(true)}
          >
            <X />
            Ungroup
          </Button>
        )}
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button
          disabled={
            busy ||
            order.length < 2 ||
            order.length > 12 ||
            !name.trim() ||
            (!selectedId && (campaign.carouselGroups?.length ?? 0) >= 12)
          }
          onClick={() => void persist()}
        >
          {busy && <LoaderCircle className="animate-spin" />}Save group
        </Button>
      </div>
    </div>
  );
}
