import { Field, Input } from '@aos/ui';

const CODE_LENGTH = 6;

/** Keeps only digits and at most six of them, so a pasted "123 456" still works. */
export function normaliseCode(value: string): string {
  return value.replace(/\D/g, '').slice(0, CODE_LENGTH);
}

export function isCompleteCode(code: string): boolean {
  return code.length === CODE_LENGTH;
}

/** The six-digit field for an authenticator code. Phones offer the number pad and autofill. */
export function CodeField(props: {
  value: string;
  onChange: (code: string) => void;
  error?: string | undefined;
  autoFocus?: boolean;
}) {
  return (
    <Field label="Six-digit code" error={props.error}>
      <Input
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={CODE_LENGTH}
        autoFocus={props.autoFocus}
        placeholder="000 000"
        className="tabular h-11 text-center font-mono text-lg tracking-[0.4em]"
        value={props.value}
        onChange={(event) => props.onChange(normaliseCode(event.target.value))}
      />
    </Field>
  );
}
