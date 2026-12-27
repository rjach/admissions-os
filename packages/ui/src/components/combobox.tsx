import { Command as CommandPrimitive } from 'cmdk';
import { Check, ChevronsUpDown, CornerDownLeft, Search, X } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Loader } from '../brand/loader';
import { fieldSurface } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './overlays';

// ---------- Command: the searchable list behind the combobox and the command menu ----------

export function Command({ className, ...props }: ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn('flex h-full w-full flex-col overflow-hidden', className)}
      {...props}
    />
  );
}

export function CommandInput({
  className,
  trailing,
  ...props
}: ComponentProps<typeof CommandPrimitive.Input> & { trailing?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 border-b px-3" cmdk-input-wrapper="">
      <Search aria-hidden="true" className="text-faint-foreground size-4 shrink-0" />
      <CommandPrimitive.Input
        className={cn(
          'placeholder:text-faint-foreground h-10 w-full min-w-0 bg-transparent text-sm outline-none max-md:text-base',
          className,
        )}
        {...props}
      />
      {trailing}
    </div>
  );
}

export function CommandList({ className, ...props }: ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      className={cn(
        'relative max-h-72 scroll-py-1 overflow-x-hidden overflow-y-auto p-1',
        className,
      )}
      {...props}
    />
  );
}

export function CommandEmpty({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      className={cn('text-muted-foreground px-3 py-6 text-center text-[13px]', className)}
      {...props}
    />
  );
}

export function CommandGroup({
  className,
  ...props
}: ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      className={cn(
        '[&_[cmdk-group-heading]]:text-faint-foreground overflow-hidden [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium',
        className,
      )}
      {...props}
    />
  );
}

export function CommandItem({ className, ...props }: ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      className={cn(
        'relative flex min-h-8 cursor-default items-center gap-2.5 rounded-[calc(var(--radius)-2px)] px-2 py-1.5 text-[13px] outline-none select-none',
        'data-[selected=true]:bg-accent data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50',
        "[&_svg]:text-muted-foreground [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
        'pointer-coarse:min-h-11',
        className,
      )}
      {...props}
    />
  );
}

export function CommandSeparator({ className }: { className?: string }) {
  return <CommandPrimitive.Separator className={cn('bg-border -mx-1 my-1 h-px', className)} />;
}

// ---------- Combobox ----------

export interface ComboboxOption {
  value: string;
  label: string;
  /** A second line: an email, a count, a code. */
  description?: string;
  /** Leading visual: an avatar or an icon. */
  icon?: ReactNode;
  /** Extra words that should find this option. */
  keywords?: string[];
}

interface ComboboxProps {
  value: string | null;
  onChange: (value: string | null) => void;
  options: readonly ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Search on the server: called with the typed text; local filtering is turned off. */
  onSearchChange?: (search: string) => void;
  loading?: boolean;
  /** Lets the person use what they typed when no option matches, such as a new flag key. */
  allowCustom?: boolean;
  /** Shows a clear button when something is chosen. */
  clearable?: boolean;
  /** What to show for a chosen value that is not in the current options, such as after a search. */
  selectedLabel?: string;
  /** Turns the typed text into a valid value, such as lower case without spaces. */
  normaliseCustom?: (text: string) => string;
  id?: string;
  disabled?: boolean;
  className?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
  /** For a control with no visible label, such as a filter above a list. */
  'aria-label'?: string;
}

/**
 * Pick one from a list you can search, so nobody has to type an ID. Keyboard:
 * type to filter, arrows move, Enter chooses, Escape closes.
 */
export function Combobox({
  value,
  onChange,
  options,
  placeholder = 'Choose',
  searchPlaceholder = 'Search',
  emptyText = 'Nothing matches',
  onSearchChange,
  loading = false,
  allowCustom = false,
  clearable = false,
  selectedLabel,
  normaliseCustom = (text) => text.trim(),
  id,
  disabled,
  className,
  ...aria
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = options.find((option) => option.value === value);
  const shownLabel = selected?.label ?? selectedLabel ?? value ?? '';
  const custom = normaliseCustom(search);
  const offerCustom =
    allowCustom && custom !== '' && !options.some((option) => option.value === custom);

  function choose(next: string | null) {
    onChange(next);
    setOpen(false);
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) return;
    setSearch('');
    onSearchChange?.('');
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <div className={cn('relative w-full', className)}>
        <PopoverTrigger asChild disabled={disabled}>
          <button
            type="button"
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-haspopup="listbox"
            className={cn(
              fieldSurface,
              'flex h-(--control-h) cursor-pointer items-center gap-2 px-3 text-left',
              'data-[state=open]:border-ring data-[state=open]:ring-ring/25 data-[state=open]:ring-[3px]',
              clearable && value ? 'pr-16' : 'pr-9',
            )}
            {...aria}
          >
            {selected?.icon ? <span className="flex shrink-0">{selected.icon}</span> : null}
            <span className={cn('min-w-0 flex-1 truncate', !value && 'text-faint-foreground')}>
              {value ? shownLabel : placeholder}
            </span>
          </button>
        </PopoverTrigger>
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
          <ChevronsUpDown aria-hidden="true" className="text-faint-foreground size-3.5" />
        </span>
        {clearable && value ? (
          <button
            type="button"
            aria-label={`Clear ${shownLabel}`}
            onClick={() => onChange(null)}
            className="text-faint-foreground hover:bg-accent hover:text-foreground absolute inset-y-0 right-8 my-auto flex size-6 items-center justify-center rounded-sm"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        ) : null}
      </div>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0">
        <Command shouldFilter={!onSearchChange} loop>
          <CommandInput
            value={search}
            onValueChange={(next) => {
              setSearch(next);
              onSearchChange?.(next);
            }}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            trailing={loading ? <Loader className="text-faint-foreground" /> : null}
          />
          <CommandList>
            {loading && options.length === 0 ? null : (
              <CommandEmpty>{offerCustom ? null : emptyText}</CommandEmpty>
            )}
            {options.map((option) => (
              <CommandItem
                key={option.value}
                value={option.value}
                keywords={[
                  option.label,
                  ...(option.description ? [option.description] : []),
                  ...(option.keywords ?? []),
                ]}
                onSelect={() => choose(option.value)}
              >
                {option.icon ? <span className="flex shrink-0">{option.icon}</span> : null}
                <span className="grid min-w-0 flex-1">
                  <span className="truncate">{option.label}</span>
                  {option.description ? (
                    <span className="text-muted-foreground truncate text-xs">
                      {option.description}
                    </span>
                  ) : null}
                </span>
                {option.value === value ? (
                  <Check aria-hidden="true" className="text-primary-ink! size-3.5" />
                ) : null}
              </CommandItem>
            ))}
            {offerCustom ? (
              <CommandItem value={`custom:${custom}`} onSelect={() => choose(custom)}>
                <CornerDownLeft aria-hidden="true" />
                <span className="truncate">
                  Use <span className="font-mono text-xs">{custom}</span>
                </span>
              </CommandItem>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
