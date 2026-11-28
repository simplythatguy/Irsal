'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, ChevronRight, Clock } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

import {
  dateFieldDay as dayValue,
  dateFieldLocalDay as localDay,
  dateFieldClockLabel as clockLabel,
  dateFieldWithinBounds,
  nextDateFieldDay,
  splitDateValue,
  formatDateValue,
  parseDateText,
  type DateFieldMode,
} from '@/lib/studio-date-field';
import { formatEventDate } from '@/lib/moment-label';

/** "Sat 14 Nov · 9:00 PM": a local date value written the way Irsal writes every event date. */
function rowValue(value: string, mode: DateFieldMode) {
  const { day, time } = splitDateValue(value, mode);
  const date = localDay(day);
  if (!date || mode === 'time') return formatDateValue(value, mode);
  const [hour, minute] = /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time.split(':').map(Number) : [0, 0];
  const instant = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), hour, minute);
  return formatEventDate(instant, 'UTC', { short: true, timed: mode === 'datetime' && !!time });
}

function timeSlots(current: string) {
  const pad = (value: number) => String(value).padStart(2, '0');
  const slots = Array.from({ length: 96 }, (_, index) =>
    `${pad(Math.floor(index / 4))}:${pad((index % 4) * 15)}`,
  );
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(current) && !slots.includes(current)) slots.push(current);
  return slots.sort();
}

/**
 * One date/time control for Studio: a field-shaped trigger that opens a
 * calendar, a one-click time list and a type-in box. Values use the native
 * input formats, so callers keep their existing parsing and saving.
 */
export function DateField({
  value,
  onValueChange,
  mode = 'date',
  optional = false,
  min,
  max,
  disabled,
  invalid,
  id,
  label,
  placeholder,
  row,
  zone,
}: {
  value: string;
  onValueChange: (value: string) => void;
  mode?: DateFieldMode;
  /** Shows Clear; an empty value is then valid. */
  optional?: boolean;
  /** Earliest selectable day, as YYYY-MM-DD or a datetime-local value. */
  min?: string;
  max?: string;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  label: string;
  placeholder?: string;
  /** Shows the field as a value row with this visible name: the date in ink-2 at right, then a chevron. */
  row?: string;
  /** Written after the row's time, as an event date names a zone that differs from the viewer's ("UTC"). */
  zone?: string;
}) {
  const [open, setOpen] = useState(false);
  const control = useId();
  const { day, time } = splitDateValue(value, mode);
  const selected = localDay(day);
  const shown = formatDateValue(value, mode);
  const [typed, setTyped] = useState(shown);
  const [typedError, setTypedError] = useState('');
  const [month, setMonth] = useState(selected);
  const list = useRef<HTMLFieldSetElement>(null);
  const seconds = mode === 'datetime' && value.length === 19 ? value.slice(16) : '';
  const minDate = min ? localDay(min.slice(0, 10)) : undefined;
  const maxDate = max ? localDay(max.slice(0, 10)) : undefined;
  function emit(next: string) {
    if (!dateFieldWithinBounds(next, mode, min, max)) {
      setTypedError('Choose a date and time within the allowed range.');
      return false;
    }
    setTyped(formatDateValue(next, mode));
    setTypedError('');
    onValueChange(next);
    return true;
  }

  useEffect(() => {
    if (!open || mode === 'date') return;
    // Bring the chosen (or a sensible daytime) slot into view.
    const target =
      list.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      list.current?.querySelector<HTMLElement>('[data-time="09:00"]');
    target?.scrollIntoView({ block: 'center' });
  }, [open, mode]);

  function openChange(next: boolean) {
    setOpen(next);
    if (next) {
      setTyped(shown);
      setTypedError('');
      setMonth(selected ?? minDate);
      requestAnimationFrame(() => {
        const target = list.current?.querySelector<HTMLElement>('[tabindex="0"]');
        if (target && list.current) list.current.scrollTop = target.offsetTop - list.current.offsetTop - list.current.clientHeight / 2;
      });
    }
  }
  function chooseDay(next: Date) {
    const nextDay = dayValue(next);
    if (mode === 'date') {
      if (emit(nextDay)) setOpen(false);
      return;
    }
    let nextTime = time || '18:00';
    if (min && min.length > 10 && min.startsWith(nextDay) && nextTime < min.slice(11, 16)) nextTime = min.slice(11, 16);
    if (max && max.length > 10 && max.startsWith(nextDay) && nextTime > max.slice(11, 16)) nextTime = max.slice(11, 16);
    emit(`${nextDay}T${nextTime}${seconds}`);
  }
  function chooseTime(next: string) {
    const nextValue = mode === 'time' ? next : `${day || dayValue(minDate ?? new Date())}T${next}${seconds ? ':00' : ''}`;
    if (emit(nextValue)) setOpen(false);
  }
  function applyTyped() {
    const parsed = parseDateText(typed, mode);
    if (parsed === null || (parsed === '' && !optional)) {
      setTypedError('Try a date or time like the example.');
      return;
    }
    if (emit(parsed)) setOpen(false);
  }
  const Icon = mode === 'time' ? Clock : CalendarDays;
  const today = new Date();
  const slots = timeSlots(time);
  const slotEnabled = (slot: string) => dateFieldWithinBounds(mode === 'time' ? slot : `${day || dayValue(minDate ?? today)}T${slot}`, mode, min, max);
  const tabSlot = slots.find((slot) => slot === time && slotEnabled(slot)) ?? slots.find((slot) => slot === '09:00' && slotEnabled(slot)) ?? slots.find(slotEnabled);
  return (
    <Popover open={open} onOpenChange={openChange}>
      {row ? (
        <PopoverTrigger
          render={
            <button
              type="button"
              id={id}
              disabled={disabled}
              className="ds-value-row"
              aria-label={label}
              data-invalid={invalid || undefined}
              aria-describedby={control + '-value' + (invalid ? ' ' + control + '-error' : '')}
            />
          }
        >
          <span className="ds-value-row-label">{row}</span>
          <span className="ds-value-row-value" data-tone={invalid ? 'danger' : undefined}>
            {shown ? rowValue(value, mode) + (zone && mode === 'datetime' && splitDateValue(value, mode).time ? ' ' + zone : '') : placeholder || 'Add'}
          </span>
          <ChevronRight className="ds-value-row-chevron" aria-hidden="true" />
        </PopoverTrigger>
      ) : (
        <div className="studio-date-field" data-invalid={invalid || undefined}>
        <PopoverTrigger
          render={
            <button
              type="button"
              id={id}
              disabled={disabled}
              className="studio-date-trigger"
              aria-label={label}
              data-invalid={invalid || undefined}
              data-empty={!shown || undefined}
              aria-describedby={control + '-value' + (invalid ? ' ' + control + '-error' : '')}
            />
          }
        >
          <Icon size={15} aria-hidden="true" />
          <span>
            {shown ||
              placeholder ||
              (mode === 'time' ? 'Choose time' : 'Choose date')}
          </span>
        </PopoverTrigger>
      </div>
      )}
      <span id={control + '-value'} className="sr-only">{shown || 'Not set'}</span>
      {invalid && (
        <span id={control + '-error'} className="sr-only">
          This local time is unavailable. Choose another time.
        </span>
      )}
      <PopoverContent
        className="studio-date-popup"
        data-mode={mode}
        align="start"
        collisionPadding={4}
        collisionAvoidance={{ side: 'shift', align: 'shift' }}
        aria-label={label}
      >
        <div
          className="studio-date-type"
        >
          <input
            aria-label={label}
            aria-invalid={!!typedError || undefined}
            aria-describedby={typedError ? control + '-typed' : undefined}
            value={typed}
            placeholder={
              mode === 'time'
                ? 'e.g. 6:30 PM'
                : mode === 'date'
                  ? 'e.g. Oct 24, 2026'
                  : 'e.g. Oct 24, 2026 6:30 PM'
            }
            onChange={(event) => {
              setTyped(event.target.value);
              setTypedError('');
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              applyTyped();
            }}
          />
          <Button type="button" variant="outline" onClick={applyTyped}>
            Apply
          </Button>
          {typedError && (
            <span id={control + '-typed'} className="studio-date-error">
              {typedError}
            </span>
          )}
        </div>
        <div className="studio-date-body">
          {mode !== 'time' && (
            <div className="studio-date-calendar">
              <div className="studio-date-shortcuts">
                {[
                  { name: 'Today', date: today },
                  { name: 'Tomorrow', date: nextDateFieldDay(today) },
                ].map(({ name, date }) => (
                  <button
                    key={name}
                    type="button"
                    disabled={
                      (!!minDate && dayValue(date) < dayValue(minDate)) ||
                      (!!maxDate && dayValue(date) > dayValue(maxDate))
                    }
                    aria-pressed={day === dayValue(date)}
                    onClick={() => {
                      setMonth(date);
                      chooseDay(date);
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <Calendar
                mode="single"
                required={!optional}
                captionLayout="dropdown"
                startMonth={new Date(Math.min(today.getFullYear() - 5, selected?.getFullYear() ?? today.getFullYear()), 0)}
                endMonth={new Date(Math.max(today.getFullYear() + 10, selected?.getFullYear() ?? today.getFullYear()), 11)}
                month={month}
                onMonthChange={setMonth}
                selected={selected}
                disabled={[
                  ...(minDate ? [{ before: minDate }] : []),
                  ...(maxDate ? [{ after: maxDate }] : []),
                ]}
                onSelect={(next: Date | undefined) => next && chooseDay(next)}
              />
            </div>
          )}
          {mode !== 'date' && (
            <fieldset
              className="studio-time-list"
              aria-label="Time"
              ref={list}

            >
              {slots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  data-time={slot}
                  aria-pressed={slot === time}
                  disabled={!slotEnabled(slot)}
                  tabIndex={slot === tabSlot ? 0 : -1}
              onKeyDown={(event) => {
                if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
                const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
                const index = buttons.findIndex((button) => button === document.activeElement);
                const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
                event.preventDefault();
                event.stopPropagation();
                buttons[nextIndex]?.focus();
              }}
                  onClick={() => chooseTime(slot)}
                >
                  {clockLabel(slot)}
                </button>
              ))}
            </fieldset>
          )}
        </div>
        {invalid && (
          <p className="social-error" role="alert">
            This local time is unavailable. Choose another time.
          </p>
        )}
        {(optional || mode === 'datetime') && (
          <div className="studio-date-footer">
            {optional && (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                disabled={!value}
                onClick={() => {
                  onValueChange('');
                  setOpen(false);
                }}
              >
                Clear
              </Button>
            )}
            {mode === 'datetime' && (
              <Button
                size="sm"
                type="button"
                disabled={invalid}
                onClick={() => typed !== shown ? applyTyped() : setOpen(false)}
              >
                Done
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
