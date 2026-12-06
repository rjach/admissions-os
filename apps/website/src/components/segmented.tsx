'use client';

import { useId } from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

/**
 * Two to five choices as a row of buttons. Built on radio inputs, so arrow keys, forms and
 * screen readers work as they expect, and styled so nothing looks like a native control.
 */
export function Segmented<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
  hint,
  error,
  required = false,
}: {
  legend: string;
  name: string;
  options: readonly SegmentOption<T>[];
  value?: T;
  onChange?: (value: T) => void;
  hint?: string;
  error?: string;
  required?: boolean;
}) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <fieldset
      className="segmented"
      aria-describedby={describedBy || undefined}
      aria-invalid={error ? true : undefined}
    >
      <legend className="label">{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="segment">
          <input
            type="radio"
            name={name}
            value={option.value}
            required={required}
            {...(onChange
              ? { checked: value === option.value, onChange: () => onChange(option.value) }
              : {})}
          />
          <span>{option.label}</span>
        </label>
      ))}
      {hint ? (
        <p id={`${id}-hint`} className="hint segmented-full">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="field-error segmented-full">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
