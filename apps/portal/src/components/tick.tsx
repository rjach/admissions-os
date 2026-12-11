import { Checkbox } from '@aos/ui';
import { CircleAlert } from 'lucide-react';
import { useId } from 'react';

/**
 * One consent or confirmation tick: the box, what ticking it means, a line of
 * explanation, and an error tied to it after a submit.
 */
export function Tick({
  checked,
  onChange,
  label,
  description,
  error,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  error?: string | undefined;
}) {
  const id = useId();
  const describedBy = [description ? `${id}-description` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3 py-1">
        <Checkbox
          id={id}
          className="mt-0.5 size-5 pointer-coarse:size-6"
          checked={checked}
          onCheckedChange={(next) => onChange(next === true)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
        />
        <span className="grid gap-0.5">
          <span className="text-sm leading-snug font-medium">{label}</span>
          {description ? (
            <span
              id={`${id}-description`}
              className="text-muted-foreground text-[13px] leading-snug"
            >
              {description}
            </span>
          ) : null}
        </span>
      </label>
      {error ? (
        <p id={`${id}-error`} className="text-destructive flex items-start gap-1.5 text-[13px]">
          <CircleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
