'use client';
import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Pin,
  Settings2,
  SquarePen,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { CampaignGroup } from '@/lib/document';
import type { DesignRow } from '@/lib/workspace';

export type DesignAction =
  | 'pin'
  | 'rename'
  | 'duplicate'
  | 'settle'
  | 'delete'
  | 'discard';
export type GroupAction = 'pin' | 'delete';

function useMenuTransition() {
  const [open, setOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  return {
    open,
    onOpenChange: setOpen,
    onOpenChangeComplete: (value: boolean) => {
      if (!value) {
        const action = pending.current;
        pending.current = null;
        action?.();
      }
    },
    run: (action: () => void) => {
      pending.current = action;
      setOpen(false);
    },
  };
}

export function CampaignMenu({
  group,
  onEdit,
  onAction,
  onNew,
  disabled = false,
}: {
  group: CampaignGroup;
  onEdit: (group: CampaignGroup) => void;
  onAction: (group: CampaignGroup, action: GroupAction) => void;
  onNew: (id: string) => void;
  disabled?: boolean;
}) {
  const menu = useMenuTransition();
  return (
    <DropdownMenu
      open={menu.open}
      onOpenChange={menu.onOpenChange}
      onOpenChangeComplete={menu.onOpenChangeComplete}
    >
      <DropdownMenuTrigger
        render={
          <button
            className="workspace-more"
            aria-label={'Options for organization ' + group.name}
            disabled={disabled}
          />
        }
      >
        <MoreHorizontal size={17} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="studio-menu">
        <DropdownMenuItem onClick={() => menu.run(() => onNew(group.id))}>
          <SquarePen />
          New event
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => menu.run(() => onEdit(group))}>
          <Pencil />
          Edit organization
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => menu.run(() => onAction(group, 'pin'))}
        >
          <Pin />
          {group.pinned ? 'Unpin organization' : 'Pin organization'}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => menu.run(() => onAction(group, 'delete'))}
        >
          <Trash2 />
          Delete organization
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DesignMenu({
  row,
  group,
  onAction,
  onEditCampaign,
  onGroupAction,
  onNew,
  disabled = false,
}: {
  row: DesignRow;
  group?: CampaignGroup;
  onAction: (id: string, action: DesignAction) => void;
  onEditCampaign: (group: CampaignGroup) => void;
  onGroupAction: (group: CampaignGroup, action: GroupAction) => void;
  onNew: (id: string) => void;
  disabled?: boolean;
}) {
  const menu = useMenuTransition();
  return (
    <DropdownMenu
      open={menu.open}
      onOpenChange={menu.onOpenChange}
      onOpenChangeComplete={menu.onOpenChangeComplete}
    >
      <DropdownMenuTrigger
        render={
          <button
            className="workspace-more"
            aria-label={'Options for event ' + row.name}
            disabled={disabled}
          />
        }
      >
        <MoreHorizontal size={16} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="studio-menu">
        <DropdownMenuItem
          onClick={() => menu.run(() => onAction(row.id, 'rename'))}
        >
          <Pencil />
          Rename event
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => menu.run(() => onAction(row.id, 'pin'))}
        >
          <Pin />
          {row.pinned ? 'Unpin event' : 'Pin event'}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => menu.run(() => onAction(row.id, 'duplicate'))}
        >
          <Copy />
          Copy event
        </DropdownMenuItem>
        {!row.draft && (
          <DropdownMenuItem
            onClick={() => menu.run(() => onAction(row.id, 'settle'))}
          >
            {row.settled ? <Undo2 /> : <Check />}
            {row.settled ? 'Reopen event' : 'End event'}
          </DropdownMenuItem>
        )}
        {group && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => menu.run(() => onNew(group.id))}>
              <FolderPlus />
              New event in this organization
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => menu.run(() => onEditCampaign(group))}
            >
              <Settings2 />
              Organization details
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => menu.run(() => onGroupAction(group, 'delete'))}
            >
              <Trash2 />
              Delete organization
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => menu.run(() => onAction(row.id, 'delete'))}
        >
          <Trash2 />
          {row.draft ? 'Discard draft' : 'Delete event'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
