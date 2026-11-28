'use client';
import { useId, type ReactNode } from 'react';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Select as SelectPrimitive } from '@base-ui/react/select';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ChoiceItem = {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  prefetchRead?: string;
};
/** Shared non-native selection control; Base UI owns focus, typeahead and keys. */
export function ChoiceSelect({
  value,
  onValueChange,
  items,
  disabled,
  className,
  id,
  'aria-label': label,
}: {
  value: string;
  onValueChange: (value: string) => void;
  items: ChoiceItem[];
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const groups = [...new Set(items.map((item) => item.group ?? ''))];
  return (
    <Select
      value={value}
      items={items}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectTrigger
        id={triggerId}
        className={cn('studio-choice', className)}
        aria-label={label}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        listLabel={label}
        listLabelledBy={label ? undefined : triggerId}
        className="studio-choice-menu"
        align="start"
        alignItemWithTrigger={false}
      >
        {groups.map((group) => (
          <SelectGroup key={group}>
            {group && <SelectLabel>{group}</SelectLabel>}
            {items
              .filter((item) => (item.group ?? '') === group)
              .map((item) => (
                <SelectItem
                  key={item.value}
                  value={item.value}
                  disabled={item.disabled}
                  data-prefetch-read={item.prefetchRead}
                >
                  {item.label}
                </SelectItem>
              ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A ValueRow (components/ui/value-row.tsx) that opens its choices: label, the chosen value in ink-2, chevron. */
export function ValueChoice({
  label,
  value,
  onValueChange,
  items,
  disabled,
  id,
  showLabel = true,
  className = 'ds-value-row',
  valueClassName = 'ds-value-row-value',
  renderValue,
}: {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  items: ChoiceItem[];
  disabled?: boolean;
  id?: string;
  showLabel?: boolean;
  className?: string;
  valueClassName?: string;
  /** Shows the chosen value as something other than its label, such as a poster thumbnail. */
  renderValue?: (value: string) => ReactNode;
}) {
  return (
    <Select
      value={value}
      items={items}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectPrimitive.Trigger id={id} className={className} aria-label={label}>
        {showLabel && <span className="ds-value-row-label">{label}</span>}
        {renderValue ? (
          <SelectPrimitive.Value className={valueClassName}>{(chosen: string) => renderValue(chosen)}</SelectPrimitive.Value>
        ) : (
          <SelectPrimitive.Value className={valueClassName} />
        )}
        <ChevronRight className="ds-value-row-chevron" size={16} aria-hidden="true" />
      </SelectPrimitive.Trigger>
      <SelectContent
        listLabel={label}
        className="studio-choice-menu"
        align="end"
        alignItemWithTrigger={false}
      >
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value} disabled={item.disabled}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
