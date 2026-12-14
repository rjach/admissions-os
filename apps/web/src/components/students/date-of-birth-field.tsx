import { Label, Select } from '@aos/ui';
import { useId, useState } from 'react';

/** Students are adults or close to it; 80 years back covers every sponsor-age edge case too. */
const YEARS_BACK = 80;
const DAYS_IN_LONGEST_MONTH = 31;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const pad = (value: number) => String(value).padStart(2, '0');

interface Parts {
  day: string;
  month: string;
  year: string;
}

function partsOf(iso: string): Parts {
  const [year = '', month = '', day = ''] = iso.split('-');
  return { day, month, year };
}

/** @returns `YYYY-MM-DD` when all three parts are chosen and form a real date, otherwise '' */
export function isoFromParts(parts: Parts): string {
  if (!parts.day || !parts.month || !parts.year) return '';
  const iso = `${parts.year}-${parts.month}-${parts.day}`;
  const date = new Date(`${iso}T00:00:00.000Z`);
  return date.toISOString().startsWith(iso) ? iso : '';
}

/**
 * A date of birth in the AD calendar, picked as day, month and year. A
 * calendar that steps a month at a time is the wrong tool for a date twenty
 * years back. Dates read from documents keep their own calendar elsewhere.
 */
export function DateOfBirthField({
  label,
  value,
  onChange,
  error,
  hint,
}: {
  label: string;
  value: string;
  /** `incomplete` is true when some parts are chosen but they do not yet make a real date. */
  onChange: (iso: string, incomplete: boolean) => void;
  error?: string | undefined;
  hint?: string;
}) {
  const id = useId();
  const [parts, setParts] = useState<Parts>(() => partsOf(value));
  const thisYear = new Date().getFullYear();
  const days = Array.from({ length: DAYS_IN_LONGEST_MONTH }, (_, index) => ({
    value: pad(index + 1),
    label: String(index + 1),
  }));
  const months = MONTH_NAMES.map((name, index) => ({ value: pad(index + 1), label: name }));
  const years = Array.from({ length: YEARS_BACK }, (_, index) => {
    const year = String(thisYear - index);
    return { value: year, label: year };
  });

  function update(next: Partial<Parts>) {
    const merged = { ...parts, ...next };
    setParts(merged);
    const iso = isoFromParts(merged);
    const started = Boolean(merged.day || merged.month || merged.year);
    onChange(iso, started && iso === '');
  }

  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <fieldset className="grid gap-2" aria-describedby={describedBy}>
      <legend className="mb-2">
        <Label asChild>
          <span>{label}</span>
        </Label>
      </legend>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_5.5rem] gap-2">
        <Select
          aria-label="Day"
          value={parts.day}
          onChange={(day) => update({ day })}
          options={days}
          placeholder="Day"
          aria-invalid={error ? true : undefined}
        />
        <Select
          aria-label="Month"
          value={parts.month}
          onChange={(month) => update({ month })}
          options={months}
          placeholder="Month"
          aria-invalid={error ? true : undefined}
        />
        <Select
          aria-label="Year"
          value={parts.year}
          onChange={(year) => update({ year })}
          options={years}
          placeholder="Year"
          aria-invalid={error ? true : undefined}
        />
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-destructive text-[13px]">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-muted-foreground text-[13px] leading-snug">
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}
