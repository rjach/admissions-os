import { Check, Minus } from 'lucide-react';
import { motion } from 'motion/react';
import {
  Checkbox as CheckboxPrimitive,
  RadioGroup as RadioPrimitive,
  Switch as SwitchPrimitive,
} from 'radix-ui';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn';

// ---------- Checkbox ----------

export function Checkbox({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'peer border-input bg-background size-4 shrink-0 cursor-pointer rounded-[4px] border shadow-[0_1px_1px_oklch(0_0_0/0.04)] outline-none',
        'transition-[background-color,border-color,box-shadow] duration-150',
        'data-[state=checked]:bg-primary data-[state=checked]:border-primary data-[state=checked]:text-primary-foreground',
        'data-[state=indeterminate]:bg-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:text-primary-foreground',
        'focus-visible:ring-ring/40 hover:border-foreground/30 focus-visible:ring-[3px]',
        'aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="motion-check flex items-center justify-center">
        {props.checked === 'indeterminate' ? (
          <Minus aria-hidden="true" className="size-3" strokeWidth={3} />
        ) : (
          <Check aria-hidden="true" className="size-3" strokeWidth={3} />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export interface ChoiceOption<Value extends string> {
  value: Value;
  label: string;
  description?: string;
}

/**
 * Pick any number from a short list, each with a line saying what it means.
 * A fieldset with a legend, so a screen reader announces the question.
 */
export function CheckboxGroup<Value extends string>({
  legend,
  options,
  value,
  onChange,
  error,
}: {
  legend: string;
  options: readonly ChoiceOption<Value>[];
  value: readonly Value[];
  onChange: (value: Value[]) => void;
  error?: string | undefined;
}) {
  const baseId = useId();
  const errorId = `${baseId}-error`;
  return (
    <fieldset
      className="grid gap-2"
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <legend className="mb-2 text-[13px] leading-none font-medium">{legend}</legend>
      <div className="bg-background divide-y overflow-hidden rounded-md border">
        {options.map((option) => {
          const id = `${baseId}-${option.value}`;
          const checked = value.includes(option.value);
          return (
            <label
              key={option.value}
              htmlFor={id}
              className={cn(
                'flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors duration-150',
                checked ? 'bg-primary-soft/60' : 'hover:bg-accent/60',
              )}
            >
              <Checkbox
                id={id}
                className="mt-0.5"
                checked={checked}
                onCheckedChange={(next) => {
                  onChange(
                    next === true
                      ? [...value, option.value]
                      : value.filter((each) => each !== option.value),
                  );
                }}
              />
              <span className="grid gap-0.5">
                <span className="text-[13px] leading-tight font-medium">{option.label}</span>
                {option.description ? (
                  <span className="text-muted-foreground text-xs leading-snug">
                    {option.description}
                  </span>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
      {error ? (
        <p id={errorId} className="text-destructive text-[13px]">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

// ---------- Switch ----------

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'peer inline-flex h-5 w-8 shrink-0 cursor-pointer items-center rounded-full border border-transparent p-0.5 outline-none',
        'transition-colors duration-200',
        'data-[state=checked]:bg-primary data-[state=unchecked]:bg-input dark:data-[state=unchecked]:bg-white/15',
        'focus-visible:ring-ring/40 focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'bg-background pointer-events-none block size-4 rounded-full shadow-[0_1px_2px_oklch(0_0_0/0.25)]',
          'transition-transform duration-200 ease-(--ease-out-soft) data-[state=checked]:translate-x-3 data-[state=unchecked]:translate-x-0',
          'dark:data-[state=checked]:bg-primary-foreground',
        )}
      />
    </SwitchPrimitive.Root>
  );
}

// ---------- Segmented control ----------

export interface SegmentOption<Value extends string> {
  value: Value;
  label: string;
  icon?: ReactNode;
}

/**
 * Pick one of two to five short options, all visible at once. A radio group
 * underneath: arrows move between options. The highlight glides to the choice.
 */
export function SegmentedControl<Value extends string>({
  value,
  onChange,
  options,
  id,
  className,
  size = 'default',
  ...aria
}: {
  value: Value;
  onChange: (value: Value) => void;
  options: readonly SegmentOption<Value>[];
  id?: string;
  className?: string;
  size?: 'default' | 'sm';
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}) {
  const layoutId = useId();
  return (
    <RadioPrimitive.Root
      id={id}
      value={value}
      onValueChange={(next) => {
        const chosen = options.find((option) => option.value === next);
        if (chosen) onChange(chosen.value);
      }}
      orientation="horizontal"
      className={cn(
        'bg-muted inline-flex w-full items-stretch gap-0.5 rounded-md p-0.5 dark:bg-white/[0.04]',
        size === 'default' ? 'h-(--control-h)' : 'h-(--control-h-sm)',
        className,
      )}
      {...aria}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <RadioPrimitive.Item
            key={option.value}
            value={option.value}
            className={cn(
              'relative flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[calc(var(--radius)-2px)] px-2.5 text-[13px] font-medium whitespace-nowrap outline-none',
              'focus-visible:ring-ring/40 transition-colors duration-150 focus-visible:ring-[3px]',
              active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              '[&_svg]:size-3.5',
            )}
          >
            {active ? (
              <motion.span
                layoutId={layoutId}
                aria-hidden="true"
                className="bg-background shadow-raised absolute inset-0 rounded-[calc(var(--radius)-2px)] dark:bg-white/10"
                transition={{ type: 'spring', stiffness: 500, damping: 38 }}
              />
            ) : null}
            <span className="relative flex items-center gap-1.5">
              {option.icon}
              {option.label}
            </span>
          </RadioPrimitive.Item>
        );
      })}
    </RadioPrimitive.Root>
  );
}
