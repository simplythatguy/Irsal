import { ChevronRight } from 'lucide-react';
import type { ComponentPropsWithRef, ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Status ink for a value: needs the host (blue), done (green), waiting (amber), failed (red). */
export type ValueTone = 'needs' | 'done' | 'warning' | 'danger';

type RowContent = {
  label: ReactNode;
  /** The current value in ink-2 at the right. Omit for a plain action row. */
  value?: ReactNode;
  tone?: ValueTone;
  /** A 16px leading icon in ink-2. */
  icon?: ReactNode;
  /** The value was just filled in: it shows in blue ink, then settles. */
  fresh?: boolean;
};

type ButtonRow = RowContent &
  Omit<ComponentPropsWithRef<'button'>, 'value' | 'children'> & { href?: undefined; control?: undefined };
type LinkRow = RowContent & Omit<ComponentPropsWithRef<'a'>, 'children'> & { href: string; control?: undefined };
/** Edits in place: the control (Switch, Checkbox, a short field) takes the chevron's place. */
type ControlRow = RowContent & { control: ReactElement; className?: string; id?: string; href?: undefined };

export type ValueRowProps = ButtonRow | LinkRow | ControlRow;

function Content({ label, value, tone, icon, fresh }: RowContent) {
  return (
    <>
      {icon && (
        <span className="ds-value-row-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="ds-value-row-label">{label}</span>
      {value !== undefined && value !== null && value !== '' && (
        <span className="ds-value-row-value" data-tone={tone} data-fresh={fresh || undefined}>
          {value}
        </span>
      )}
    </>
  );
}

/**
 * One row grammar for every setting that has a value: label at left, value in ink-2 at right,
 * then a chevron when the row opens something, or the inline control when it edits in place.
 * 52px on desktop, 56px on phones; hairlines between rows are inset to the text. Rows inside a
 * `.ds-value-list` put their text on the column edge and let the hover fill bleed past it.
 */
export function ValueRow(props: ValueRowProps) {
  if (props.control !== undefined) {
    const { label, value, tone, icon, fresh, control, className, id } = props;
    return (
      <div id={id} className={cn('ds-value-row', className)} data-control="">
        <Content label={label} value={value} tone={tone} icon={icon} fresh={fresh} />
        <span className="ds-value-row-control">{control}</span>
      </div>
    );
  }
  if (typeof props.href === 'string') {
    const { label, value, tone, icon, fresh, className, ...link } = props;
    return (
      <a {...link} className={cn('ds-value-row', className)}>
        <Content label={label} value={value} tone={tone} icon={icon} fresh={fresh} />
        <ChevronRight className="ds-value-row-chevron" aria-hidden="true" />
      </a>
    );
  }
  const { label, value, tone, icon, fresh, className, type = 'button', ...button } = props;
  return (
    <button {...button} type={type} className={cn('ds-value-row', className)}>
      <Content label={label} value={value} tone={tone} icon={icon} fresh={fresh} />
      <ChevronRight className="ds-value-row-chevron" aria-hidden="true" />
    </button>
  );
}

/** A run of value rows. Space separates groups; hairlines separate rows. */
export function ValueList({ className, ...props }: ComponentPropsWithRef<'div'>) {
  return <div {...props} className={cn('ds-value-list', className)} />;
}
