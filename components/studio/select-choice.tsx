'use client';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
export function Choice({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) => {
        if (v) onChange(v);
      }}
      items={items}
    >
      <SelectTrigger
        id={label.toLowerCase().replaceAll(' ', '-')}
        aria-label={label}
        className="studio-select-trigger"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        listLabel={label}
        className="studio-select-menu"
        align="start"
        alignItemWithTrigger={false}
        sideOffset={6}
      >
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {i.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
