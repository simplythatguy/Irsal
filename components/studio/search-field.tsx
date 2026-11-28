import type { ComponentProps } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';

/** The one search field: the shared input with the search glyph inside its start. */
export function SearchField({ className, ...props }: ComponentProps<typeof Input>) {
  return (
    <span className={'ds-search' + (className ? ' ' + className : '')}>
      <Search size={16} aria-hidden="true" />
      <Input type="search" {...props} />
    </span>
  );
}
