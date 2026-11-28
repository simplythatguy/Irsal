'use client';
import { cloneElement, type ReactElement, type ReactNode } from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

// Rail icons are unlabeled above phone widths, so each one gets the shared
// hover/focus tooltip. The first child is the trigger; the rest is its content.
export function RailTooltip({
  label,
  enabled,
  slot = 'button',
  side = 'right',
  children,
}: {
  label: string;
  enabled: boolean;
  side?: 'right' | 'bottom' | 'top';
  /** Keeps a shared Button's slot styling; plain triggers pass their own. */
  slot?: string;
  children: [ReactElement<{ children?: ReactNode }>, ...ReactNode[]];
}) {
  const [trigger, ...content] = children;
  if (!enabled) return cloneElement(trigger, undefined, ...content);
  return (
    <Tooltip>
      <TooltipTrigger data-slot={slot} render={trigger}>
        {content}
      </TooltipTrigger>
      <TooltipContent role="tooltip" side={side} sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
