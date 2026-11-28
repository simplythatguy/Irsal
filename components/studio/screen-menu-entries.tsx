'use client';
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import type { ScreenMenuItem } from './screen-menu';

/**
 * Renders screen menu items the same way in a screen's own ··· and in the phone header's More.
 * A submenu whose every item carries `checked` is one choice, so it renders as radio items.
 */
export function ScreenMenuEntries({ items }: { items: ScreenMenuItem[] }) {
  return items.map((item) =>
    item.items ? (
      <DropdownMenuSub key={item.label}>
        <DropdownMenuSubTrigger disabled={item.disabled}>{item.label}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="studio-menu">
          {item.items.every((child) => child.checked !== undefined) ? (
            <DropdownMenuRadioGroup
              value={String(item.items.findIndex((child) => child.checked))}
              onValueChange={(value: string) => item.items?.[Number(value)]?.onSelect()}
            >
              {item.items.map((child, index) => (
                <DropdownMenuRadioItem key={child.label} value={String(index)} disabled={child.disabled} closeOnClick>
                  {child.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          ) : (
            <ScreenMenuEntries items={item.items} />
          )}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    ) : item.checked === undefined ? (
      <DropdownMenuItem key={item.label} disabled={item.disabled} onClick={item.onSelect}>
        {item.label}
      </DropdownMenuItem>
    ) : (
      <DropdownMenuCheckboxItem key={item.label} closeOnClick disabled={item.disabled} checked={item.checked} onCheckedChange={item.onSelect}>
        {item.label}
      </DropdownMenuCheckboxItem>
    ),
  );
}
