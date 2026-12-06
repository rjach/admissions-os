'use client';

import { type HTMLInputTypeAttribute, useId } from 'react';

/**
 * A labelled text input with its hint and error tied to it for screen readers.
 * Controlled when `onChange` is given; otherwise a plain form field.
 */
export function TextField({
  label,
  hint,
  error,
  name,
  value,
  onChange,
  type = 'text',
  inputMode,
  autoComplete = 'off',
  required = false,
  maxLength,
  tabular = false,
}: {
  label: string;
  hint?: string;
  error?: string;
  name?: string;
  value?: string;
  onChange?: (value: string) => void;
  type?: HTMLInputTypeAttribute;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'tel';
  autoComplete?: string;
  required?: boolean;
  maxLength?: number;
  tabular?: boolean;
}) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        className={`input${tabular ? ' tabular' : ''}`}
        inputMode={inputMode}
        autoComplete={autoComplete}
        required={required}
        maxLength={maxLength}
        aria-describedby={describedBy || undefined}
        aria-invalid={error ? true : undefined}
        {...(onChange
          ? { value: value ?? '', onChange: (event) => onChange(event.target.value) }
          : {})}
      />
      {hint ? (
        <p id={`${id}-hint`} className="hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
