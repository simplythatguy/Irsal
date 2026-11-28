'use client';
import { useState } from 'react';
import { loadCarouselGroups } from './screen-modules';
import {
  Copy,
  History,
  Layers,
  MoreHorizontal,
  Plus,
  Redo2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { type DesignCanvas, type Format } from '@/lib/document';
import type { DesignSize } from '@/lib/social-formats';
import { CanvasFormatPicker } from './canvas-format-picker';
import { useIsMobile } from '@/hooks/use-mobile';
import { useScreenMenu, type ScreenMenuItem } from './screen-menu';

type Props = {
  canvas: DesignCanvas;
  count: number;
  disabled: boolean;
  aiBusy?: boolean;
  connected?: boolean;
  onFormat: (format: Format, size?: DesignSize) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onAdd: (format: Format, size?: DesignSize) => void;
  onCustom: () => void;
  onGroups?: () => void;
  onHistory?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
};
export function CanvasActions({
  canvas,
  count,
  disabled,
  aiBusy,
  connected,
  onFormat,
  onDuplicate,
  onDelete,
  onAdd,
  onCustom,
  onGroups,
  onHistory,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: Props) {
  const hasPoster = canvas.document.layers.length > 0;
  const [picker, setPicker] = useState<'size' | 'new' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const title =
    picker === 'new'
      ? 'New poster'
      : hasPoster
        ? connected
          ? 'New size'
          : 'Duplicate in another size'
        : 'Choose poster size';
  // Phones show one More, in the header: the poster's options join it there.
  const phone = useIsMobile(641);
  const menuItems: ScreenMenuItem[] = [
    ...(onUndo && onRedo
      ? [
          { label: 'Undo', disabled: !canUndo, onSelect: onUndo },
          { label: 'Redo', disabled: !canRedo, onSelect: onRedo },
        ]
      : []),
    ...(onGroups ? [{ label: 'Carousel groups', onSelect: onGroups }] : []),
    // The phone header's event menu already offers Version history.
    ...(onHistory && !phone ? [{ label: 'Version history', onSelect: onHistory }] : []),
    { label: 'Duplicate poster', disabled: disabled || count >= 12, onSelect: onDuplicate },
    { label: 'New poster', disabled: disabled || count >= 12, onSelect: () => setPicker('new') },
    { label: 'Remove poster', disabled: disabled || count <= 1, onSelect: () => setDeleteOpen(true) },
  ];
  useScreenMenu(menuItems, phone);
  return (
    <fieldset
      className="canvas-side-actions"
      aria-label={'Actions for ' + canvas.name}
    >
      <Popover
        open={!!picker}
        onOpenChange={(open) => setPicker(open ? 'size' : null)}
      >
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="canvas-size-trigger"
              aria-label={hasPoster ? 'New size' : 'Choose poster size'}
              title={hasPoster ? 'New size' : 'Choose poster size'}
              disabled={disabled || (hasPoster && (aiBusy || count >= 12))}
            />
          }
        >
          <Plus size={18} />
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="center"
          collisionAvoidance={{
            side: 'shift',
            align: 'shift',
            fallbackAxisSide: 'none',
          }}
          collisionPadding={12}
          className="canvas-ratio-popover canvas-social-formats"
        >
          <PopoverTitle>{title}</PopoverTitle>
          <CanvasFormatPicker
            canvas={canvas}
            adding={picker === 'new'}
            onSelect={(format, size) => {
              if (picker === 'new') onAdd(format, size);
              else onFormat(format, size);
              setPicker(null);
            }}
          />
          <Button
            variant="ghost"
            className="custom-size-link"
            onClick={() => {
              setPicker(null);
              onCustom();
            }}
          >
            Custom dimensions
          </Button>
        </PopoverContent>
      </Popover>
      {!phone && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="canvas-options-trigger"
                aria-label="Poster options"
              />
            }
          >
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="studio-menu" side="left" align="start">
            {onUndo && onRedo && (
              <>
                <DropdownMenuItem disabled={!canUndo} onClick={onUndo}>
                  <Undo2 />
                  Undo
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!canRedo} onClick={onRedo}>
                  <Redo2 />
                  Redo
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            {onGroups && (
              <DropdownMenuItem
                onClick={onGroups}
                onPointerEnter={() => void loadCarouselGroups().catch(() => {})}
                onFocus={() => void loadCarouselGroups().catch(() => {})}
              >
                <Layers />
                Carousel groups
              </DropdownMenuItem>
            )}
            {onHistory && (
              <DropdownMenuItem onClick={onHistory}>
                <History />
                Version history
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              disabled={disabled || count >= 12}
              onClick={onDuplicate}
            >
              <Copy />
              Duplicate poster
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={disabled || count >= 12}
              onClick={() => setPicker('new')}
            >
              <Plus />
              New poster
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={disabled || count <= 1}
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 />
              Remove poster
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="calm-dialog">
          <DialogHeader>
            <DialogTitle>Remove this poster?</DialogTitle>
          </DialogHeader>
          <p>It will also leave any carousel groups.</p>
          <div className="dialog-actions">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                onDelete();
                setDeleteOpen(false);
              }}
            >
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </fieldset>
  );
}
