import { Check, RotateCcw } from 'lucide-react';
import { RadioGroup as RadioPrimitive } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { Button } from '../components/button';
import { SegmentedControl } from '../components/choice';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/overlays';
import { cn } from '../lib/cn';
import {
  DEFAULT_PREFERENCES,
  FONTS,
  MODES,
  THEMES,
  type Font,
  type Mode,
  type Preferences,
  type Theme,
} from '../preferences/options';
import { usePreferences } from '../preferences/store';
import { useShell } from './shell-context';
import { MODE_LABELS } from './user-menu';

const THEME_LABELS: Record<Theme, string> = {
  indigo: 'Indigo',
  blue: 'Blue',
  teal: 'Teal',
  violet: 'Violet',
  amber: 'Amber',
  rose: 'Rose',
  graphite: 'Graphite',
};

const FONT_LABELS: Record<Font, { name: string; note: string }> = {
  inter: { name: 'Inter', note: 'Neutral and very legible' },
  geist: { name: 'Geist', note: 'Crisp and modern' },
  plex: { name: 'IBM Plex Sans', note: 'Warm, a little technical' },
  manrope: { name: 'Manrope', note: 'Rounded and open' },
  system: { name: 'System', note: "Your device's own font" },
};

function Row({
  label,
  description,
  children,
  labelId,
}: {
  label: string;
  description: string;
  children: ReactNode;
  labelId: string;
}) {
  return (
    <div className="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-6">
      <div>
        <p id={labelId} className="text-[13px] font-medium">
          {label}
        </p>
        <p className="text-muted-foreground mt-0.5 text-xs leading-snug">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A tiny drawing of the app in one mode, made from the real tokens of that mode. */
function ModePreview({ mode, theme }: { mode: 'light' | 'dark'; theme: Theme }) {
  return (
    <span
      data-mode={mode}
      data-theme={theme}
      className="bg-frame flex h-full w-full gap-1 p-1.5"
      aria-hidden="true"
    >
      <span className="flex w-1/4 flex-col gap-1 pt-1">
        <span className="bg-primary h-1.5 w-3/4 rounded-full" />
        <span className="bg-sidebar-active h-1.5 w-full rounded-full" />
        <span className="bg-muted-foreground/25 h-1.5 w-2/3 rounded-full" />
      </span>
      <span className="bg-background flex flex-1 flex-col gap-1 rounded-[4px] p-1.5 shadow-[var(--shadow-panel)]">
        <span className="bg-foreground/70 h-1.5 w-1/2 rounded-full" />
        <span className="bg-muted-foreground/30 h-1 w-3/4 rounded-full" />
        <span className="bg-muted-foreground/30 h-1 w-2/3 rounded-full" />
      </span>
    </span>
  );
}

function ModeChoice({
  value,
  theme,
  onChange,
  labelId,
}: {
  value: Mode;
  theme: Theme;
  onChange: (mode: Mode) => void;
  labelId: string;
}) {
  return (
    <RadioPrimitive.Root
      aria-labelledby={labelId}
      value={value}
      onValueChange={(next) => {
        const chosen = MODES.find((mode) => mode === next);
        if (chosen) onChange(chosen);
      }}
      className="grid grid-cols-3 gap-2.5"
    >
      {MODES.map((mode) => (
        <RadioPrimitive.Item
          key={mode}
          value={mode}
          className="group focus-visible:ring-ring/40 grid gap-1.5 rounded-lg text-left outline-none focus-visible:ring-[3px]"
        >
          <span
            className={cn(
              'relative block aspect-[16/10] overflow-hidden rounded-lg border transition-shadow',
              'group-data-[state=checked]:border-primary group-data-[state=checked]:ring-primary/25 group-data-[state=checked]:ring-[3px]',
              'group-hover:border-foreground/25',
            )}
          >
            {mode === 'system' ? (
              <span className="flex h-full">
                <span className="w-1/2 overflow-hidden">
                  <span className="block h-full w-[200%]">
                    <ModePreview mode="light" theme={theme} />
                  </span>
                </span>
                <span className="w-1/2 overflow-hidden">
                  <span className="-ml-[100%] block h-full w-[200%]">
                    <ModePreview mode="dark" theme={theme} />
                  </span>
                </span>
              </span>
            ) : (
              <ModePreview mode={mode} theme={theme} />
            )}
          </span>
          <span className="text-muted-foreground group-data-[state=checked]:text-foreground px-0.5 text-xs font-medium">
            {MODE_LABELS[mode]}
          </span>
        </RadioPrimitive.Item>
      ))}
    </RadioPrimitive.Root>
  );
}

function ThemeChoice({
  value,
  onChange,
  labelId,
}: {
  value: Theme;
  onChange: (theme: Theme) => void;
  labelId: string;
}) {
  const mode = typeof document === 'undefined' ? 'light' : document.documentElement.dataset.mode;
  return (
    <RadioPrimitive.Root
      aria-labelledby={labelId}
      value={value}
      onValueChange={(next) => {
        const chosen = THEMES.find((theme) => theme === next);
        if (chosen) onChange(chosen);
      }}
      orientation="horizontal"
      className="flex flex-wrap gap-2"
    >
      {THEMES.map((theme) => (
        <RadioPrimitive.Item
          key={theme}
          value={theme}
          aria-label={THEME_LABELS[theme]}
          title={THEME_LABELS[theme]}
          data-mode={mode}
          data-theme={theme}
          className={cn(
            'bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-full outline-none',
            'ring-offset-popover ring-offset-2 transition-[box-shadow,transform] duration-150 hover:scale-110',
            'focus-visible:ring-ring data-[state=checked]:ring-foreground/70 focus-visible:ring-2 data-[state=checked]:ring-2',
            'pointer-coarse:size-10',
          )}
        >
          <RadioPrimitive.Indicator>
            <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
          </RadioPrimitive.Indicator>
        </RadioPrimitive.Item>
      ))}
    </RadioPrimitive.Root>
  );
}

function FontChoice({
  value,
  onChange,
  labelId,
}: {
  value: Font;
  onChange: (font: Font) => void;
  labelId: string;
}) {
  return (
    <RadioPrimitive.Root
      aria-labelledby={labelId}
      value={value}
      onValueChange={(next) => {
        const chosen = FONTS.find((font) => font === next);
        if (chosen) onChange(chosen);
      }}
      className="bg-background divide-y overflow-hidden rounded-lg border"
    >
      {FONTS.map((font) => (
        <RadioPrimitive.Item
          key={font}
          value={font}
          data-font={font}
          className={cn(
            'group flex w-full items-center gap-3 px-3 py-2 text-left font-sans outline-none',
            'hover:bg-accent/60 focus-visible:bg-accent data-[state=checked]:bg-primary-soft/60',
          )}
        >
          <span className="w-9 text-xl leading-none font-medium tracking-tight">Aa</span>
          <span className="grid flex-1 leading-tight">
            <span className="text-[13px] font-medium">{FONT_LABELS[font].name}</span>
            <span className="text-muted-foreground text-xs">{FONT_LABELS[font].note}</span>
          </span>
          <RadioPrimitive.Indicator>
            <Check aria-hidden="true" className="text-primary-ink size-4" />
          </RadioPrimitive.Indicator>
        </RadioPrimitive.Item>
      ))}
    </RadioPrimitive.Root>
  );
}

/**
 * How the app looks and moves on this device. Every change shows at once and
 * is kept for next time. Nothing here is sent to the server.
 */
export function AppearanceDialog() {
  const { appearanceOpen, setAppearanceOpen } = useShell();
  const { preferences, set, reset } = usePreferences();
  const ids = useId();
  const labelId = (key: keyof Preferences) => `${ids}-${key}`;
  const isDefault = JSON.stringify(preferences) === JSON.stringify(DEFAULT_PREFERENCES);

  return (
    <Dialog open={appearanceOpen} onOpenChange={setAppearanceOpen}>
      <DialogContent className="gap-0 p-0 sm:top-[8vh] sm:max-h-[84dvh] sm:max-w-2xl">
        <DialogHeader className="border-b px-6 pt-5 pb-4">
          <DialogTitle>Appearance</DialogTitle>
          <DialogDescription>
            Changes show straight away and are kept on this device.
          </DialogDescription>
        </DialogHeader>
        <div className="relative divide-y overflow-y-auto px-6 py-5">
          <Row
            label="Theme"
            description="Light, dark, or follow your device."
            labelId={labelId('mode')}
          >
            <ModeChoice
              labelId={labelId('mode')}
              value={preferences.mode}
              theme={preferences.theme}
              onChange={(mode) => set({ mode })}
            />
          </Row>
          <Row
            label="Accent"
            description="The colour of buttons, links and focus."
            labelId={labelId('theme')}
          >
            <ThemeChoice
              labelId={labelId('theme')}
              value={preferences.theme}
              onChange={(theme) => set({ theme })}
            />
          </Row>
          <Row
            label="Font"
            description="Used for all text except codes and IDs."
            labelId={labelId('font')}
          >
            <FontChoice
              labelId={labelId('font')}
              value={preferences.font}
              onChange={(font) => set({ font })}
            />
          </Row>
          <Row label="Text size" description="Scales every screen." labelId={labelId('textSize')}>
            <SegmentedControl
              aria-labelledby={labelId('textSize')}
              value={preferences.textSize}
              onChange={(textSize) => set({ textSize })}
              options={[
                { value: 'small', label: 'Small' },
                { value: 'default', label: 'Default' },
                { value: 'large', label: 'Large' },
              ]}
            />
          </Row>
          <Row
            label="Density"
            description="Compact fits more rows on a screen. Touch screens keep large targets."
            labelId={labelId('density')}
          >
            <SegmentedControl
              aria-labelledby={labelId('density')}
              value={preferences.density}
              onChange={(density) => set({ density })}
              options={[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'compact', label: 'Compact' },
              ]}
            />
          </Row>
          <Row
            label="Corners"
            description="How round buttons, fields and cards are."
            labelId={labelId('radius')}
          >
            <SegmentedControl
              aria-labelledby={labelId('radius')}
              value={preferences.radius}
              onChange={(radius) => set({ radius })}
              options={[
                { value: 'sharp', label: 'Sharp' },
                { value: 'default', label: 'Default' },
                { value: 'round', label: 'Round' },
              ]}
            />
          </Row>
          <Row
            label="Sidebar"
            description="Icons only leaves more room for the page."
            labelId={labelId('sidebar')}
          >
            <SegmentedControl
              aria-labelledby={labelId('sidebar')}
              value={preferences.sidebar}
              onChange={(sidebar) => set({ sidebar })}
              options={[
                { value: 'expanded', label: 'Full' },
                { value: 'collapsed', label: 'Icons only' },
              ]}
            />
          </Row>
          <Row
            label="Motion"
            description="Match device follows your system's reduce-motion setting."
            labelId={labelId('motion')}
          >
            <SegmentedControl
              aria-labelledby={labelId('motion')}
              value={preferences.motion}
              onChange={(motion) => set({ motion })}
              options={[
                { value: 'system', label: 'Device' },
                { value: 'full', label: 'Full' },
                { value: 'reduced', label: 'Reduced' },
                { value: 'off', label: 'Off' },
              ]}
            />
          </Row>
        </div>
        <div className="flex items-center justify-between gap-2 border-t px-6 py-3">
          <Button variant="quiet" size="sm" onClick={reset} disabled={isDefault}>
            <RotateCcw aria-hidden="true" />
            Reset to defaults
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAppearanceOpen(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
