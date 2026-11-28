'use client';
import { ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { ValueTone } from '@/components/ui/value-row';

/**
 * A value row that opens its fields in place: the label, the current value and a chevron, then the
 * fields under it once opened. It sits in a `ValueList` beside ordinary rows and shares their
 * hairlines. The open state is the host's own after the first render, so clearing a field never
 * folds it away mid-edit. An empty value reads "Add", the action that fills it.
 */
export function ValueDisclosure({
  label,
  value,
  tone,
  icon,
  defaultOpen = false,
  id,
  children,
}: {
  label: ReactNode;
  /** Empty while nothing is set. */
  value: ReactNode;
  tone?: ValueTone;
  /** A 16px leading icon, as on the rows beside it. */
  icon?: ReactNode;
  defaultOpen?: boolean;
  id?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details id={id} className="v2m-value-disclosure" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="ds-value-row">
        {icon && (
          <span className="ds-value-row-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <span className="ds-value-row-label">{label}</span>
        <span className="ds-value-row-value" data-tone={tone}>
          {value === '' || value == null ? 'Add' : value}
        </span>
        <ChevronRight className="ds-value-row-chevron" aria-hidden="true" />
      </summary>
      <div className="v2m-value-disclosure-body">{children}</div>
    </details>
  );
}
