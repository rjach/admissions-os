import { Check, ChevronsUpDown } from 'lucide-react';
import { Select as SelectPrimitive } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { fieldSurface } from './input';
import { floatingSurface } from './overlays';

export interface SelectOption<Value extends string> {
  value: Value;
  label: string;
  /** A second line that says what choosing this means. */
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface SelectProps<Value extends string> {
  value: Value | '';
  onChange: (value: Value) => void;
  options: readonly SelectOption<Value>[];
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  'aria-label'?: string;
}

/**
 * Pick one of a short, fixed list. Keyboard: arrows move, typing jumps to a
 * match, Enter chooses, Escape closes. For long or searchable lists use
 * Combobox.
 */
export function Select<Value extends string>({
  value,
  onChange,
  options,
  placeholder = 'Choose',
  id,
  disabled,
  className,
  ...aria
}: SelectProps<Value>) {
  const hasDescriptions = options.some((option) => option.description);
  return (
    <SelectPrimitive.Root
      // Radix reads '' as "nothing chosen, show the placeholder". Passing undefined instead
      // would make the select uncontrolled until the first choice, which React warns about.
      value={value}
      onValueChange={(next) => {
        const chosen = options.find((option) => option.value === next);
        if (chosen) onChange(chosen.value);
      }}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        data-slot="select-trigger"
        className={cn(
          fieldSurface,
          'group flex h-(--control-h) cursor-pointer items-center justify-between gap-2 px-3 text-left',
          'data-placeholder:text-faint-foreground data-[state=open]:border-ring data-[state=open]:ring-ring/25 data-[state=open]:ring-[3px]',
          '[&_svg]:shrink-0',
          className,
        )}
        {...aria}
      >
        <span className="flex min-w-0 items-center gap-2 truncate [&_[data-description]]:hidden">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronsUpDown aria-hidden="true" className="text-faint-foreground size-3.5" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={6}
          className={cn(
            floatingSurface,
            'motion-pop relative max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) origin-(--radix-select-content-transform-origin) overflow-hidden',
            hasDescriptions && 'max-w-[min(26rem,calc(100vw-2rem))]',
          )}
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                className={cn(
                  'relative flex cursor-default items-start gap-2.5 rounded-[calc(var(--radius)-2px)] py-1.5 pr-8 pl-2 text-[13px] outline-none select-none',
                  'data-highlighted:bg-accent data-disabled:pointer-events-none data-disabled:opacity-50',
                  hasDescriptions ? 'py-2' : 'min-h-8 items-center',
                  'pointer-coarse:min-h-11',
                )}
              >
                {option.icon ? (
                  <span className="text-muted-foreground mt-px flex [&_svg]:size-4">
                    {option.icon}
                  </span>
                ) : null}
                <span className="grid min-w-0 gap-0.5">
                  <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                  {option.description ? (
                    <span data-description className="text-muted-foreground text-xs leading-snug">
                      {option.description}
                    </span>
                  ) : null}
                </span>
                <SelectPrimitive.ItemIndicator className="absolute top-1/2 right-2 flex -translate-y-1/2">
                  <Check aria-hidden="true" className="text-primary-ink size-3.5" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
