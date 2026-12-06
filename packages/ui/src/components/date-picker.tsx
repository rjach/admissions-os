import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '../lib/cn';
import {
  addDays,
  addMonths,
  isOutOfRange,
  monthGrid,
  parseIsoDate,
  startOfMonth,
  todayIso,
} from './calendar-math';
import { fieldSurface } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './overlays';

const DAYS_PER_WEEK = 7;
const LOCALE = 'en-GB';
const displayFormat = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthFormat = new Intl.DateTimeFormat(LOCALE, {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const fullFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'full', timeZone: 'UTC' });
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** @returns the date as people read it, such as "6 Dec 2026" */
export function formatIsoDate(iso: string): string {
  const date = parseIsoDate(iso);
  return date ? displayFormat.format(date) : iso;
}

export interface DatePreset {
  label: string;
  /** Days from today. */
  days?: number;
  /** Months from today. */
  months?: number;
}

const KEY_STEPS: Record<string, (iso: string) => string> = {
  ArrowLeft: (iso) => addDays(iso, -1),
  ArrowRight: (iso) => addDays(iso, 1),
  ArrowUp: (iso) => addDays(iso, -DAYS_PER_WEEK),
  ArrowDown: (iso) => addDays(iso, DAYS_PER_WEEK),
  PageUp: (iso) => addMonths(iso, -1),
  PageDown: (iso) => addMonths(iso, 1),
};

/**
 * A month calendar. Arrows move by day and week, Page Up and Page Down by
 * month, Enter or Space chooses. Dates outside `min` and `max` cannot be chosen.
 */
export function Calendar({
  value,
  onChange,
  min,
  max,
  today = todayIso(),
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  today?: string;
}) {
  const [focused, setFocused] = useState(value || (min && min > today ? min : today));
  const [month, setMonth] = useState(startOfMonth(focused));
  const gridRef = useRef<HTMLDivElement>(null);
  const moveFocusRef = useRef(false);

  useEffect(() => {
    if (!moveFocusRef.current) return;
    moveFocusRef.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-iso="${focused}"]`)?.focus();
  }, [focused, month]);

  function focusDate(iso: string) {
    moveFocusRef.current = true;
    setFocused(iso);
    if (startOfMonth(iso) !== month) setMonth(startOfMonth(iso));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = KEY_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    focusDate(step(focused));
  }

  function showMonth(offset: number) {
    const next = addMonths(month, offset);
    setMonth(next);
    setFocused(startOfMonth(next));
  }

  return (
    <div className="w-[17.5rem] p-2">
      <div className="mb-2 flex items-center justify-between pl-2">
        <p aria-live="polite" className="text-[13px] font-semibold">
          {monthFormat.format(parseIsoDate(month) ?? new Date())}
        </p>
        <div className="flex">
          {[
            { offset: -1, label: 'Previous month', Icon: ChevronLeft },
            { offset: 1, label: 'Next month', Icon: ChevronRight },
          ].map(({ offset, label, Icon }) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              onClick={() => showMonth(offset)}
              className="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/40 flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-[3px]"
            >
              <Icon aria-hidden="true" className="size-4" />
            </button>
          ))}
        </div>
      </div>
      <div
        role="grid"
        ref={gridRef}
        onKeyDown={handleKeyDown}
        className="grid grid-cols-7 gap-y-0.5"
      >
        {WEEKDAYS.map((weekday) => (
          <span
            key={weekday}
            role="columnheader"
            className="text-faint-foreground flex h-7 items-center justify-center text-[11px] font-medium"
          >
            {weekday}
          </span>
        ))}
        {monthGrid(month).map((day) => {
          const disabled = isOutOfRange(day.iso, min, max);
          const selected = day.iso === value;
          const date = parseIsoDate(day.iso);
          return (
            <button
              key={day.iso}
              type="button"
              role="gridcell"
              data-iso={day.iso}
              tabIndex={day.iso === focused ? 0 : -1}
              disabled={disabled}
              aria-selected={selected}
              aria-label={date ? fullFormat.format(date) : day.iso}
              aria-current={day.iso === today ? 'date' : undefined}
              onClick={() => onChange(day.iso)}
              onFocus={() => setFocused(day.iso)}
              className={cn(
                'tabular relative mx-auto flex size-9 items-center justify-center rounded-md text-[13px] outline-none',
                'focus-visible:ring-ring/50 transition-colors duration-100 focus-visible:ring-2',
                day.inMonth ? 'text-foreground' : 'text-faint-foreground/70',
                !selected && !disabled && 'hover:bg-accent',
                selected && 'bg-primary text-primary-foreground font-semibold',
                disabled && 'cursor-not-allowed line-through opacity-35',
                day.iso === today &&
                  !selected &&
                  'text-primary-ink after:bg-primary-ink font-semibold after:absolute after:bottom-1 after:size-1 after:rounded-full',
              )}
            >
              {day.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A date field that opens a calendar. The value is `YYYY-MM-DD` in UTC, the
 * format the API takes. Presets offer the dates people usually want.
 */
export function DatePicker({
  value,
  onChange,
  min,
  max,
  presets,
  placeholder = 'Pick a date',
  id,
  disabled,
  ...aria
}: {
  value: string;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  presets?: readonly DatePreset[];
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const [open, setOpen] = useState(false);
  const today = todayIso();

  function choose(iso: string) {
    onChange(iso);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          id={id}
          aria-haspopup="dialog"
          className={cn(
            fieldSurface,
            'flex h-(--control-h) cursor-pointer items-center gap-2 px-3 text-left',
            'data-[state=open]:border-ring data-[state=open]:ring-ring/25 data-[state=open]:ring-[3px]',
          )}
          {...aria}
        >
          <CalendarDays aria-hidden="true" className="text-faint-foreground size-4 shrink-0" />
          <span className={cn('tabular flex-1 truncate', !value && 'text-faint-foreground')}>
            {value ? formatIsoDate(value) : placeholder}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="flex p-0" aria-label="Choose a date">
        {presets?.length ? (
          <div className="flex w-32 flex-col gap-0.5 border-r p-2">
            {presets.map((preset) => {
              const iso = addMonths(addDays(today, preset.days ?? 0), preset.months ?? 0);
              const blocked = isOutOfRange(iso, min, max);
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={blocked}
                  onClick={() => choose(iso)}
                  className={cn(
                    'hover:bg-accent focus-visible:ring-ring/40 rounded-md px-2 py-1.5 text-left text-[13px] outline-none focus-visible:ring-[3px] disabled:opacity-40',
                    iso === value && 'bg-accent font-medium',
                  )}
                >
                  {preset.label}
                  <span className="text-faint-foreground tabular block text-[11px]">
                    {formatIsoDate(iso)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}
        <Calendar value={value} onChange={choose} today={today} min={min} max={max} />
      </PopoverContent>
    </Popover>
  );
}
