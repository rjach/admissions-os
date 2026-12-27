import { motion } from 'motion/react';
import { useId, type ReactNode } from 'react';
import { TooltipProvider } from '../components/overlays';
import { Toaster } from '../components/toaster';
import { cn } from '../lib/cn';
import { MotionProvider, transitions } from '../motion';
import { ShellProvider } from './shell-context';
import { SidebarTrigger } from './sidebar';

/**
 * The providers every app needs once, at its root: motion preference,
 * tooltips and toasts. Signed-out screens use it too.
 */
export function UiRoot({ children }: { children: ReactNode }) {
  return (
    <MotionProvider>
      <TooltipProvider>
        {children}
        <Toaster />
      </TooltipProvider>
    </MotionProvider>
  );
}

/**
 * The first stop for a keyboard: a link to the page's main content. It takes no space and has no size until it is
 * focused, so its padding applies only then.
 */
export function SkipLink({ children }: { children: ReactNode }) {
  return (
    <a
      href="#main"
      className="bg-primary text-primary-foreground sr-only z-50 rounded-md text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:px-3 focus:py-2"
    >
      {children}
    </a>
  );
}

/**
 * The signed-in frame: the sidebar on the left and the page on a raised panel
 * beside it. On a phone the panel fills the screen and the sidebar is a sheet.
 */
export function AppFrame({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  return (
    <ShellProvider>
      <SkipLink>Skip to content</SkipLink>
      <div className="bg-frame flex min-h-dvh print:bg-transparent">
        {sidebar}
        <div className="flex min-w-0 flex-1 flex-col md:py-2 md:pr-2 print:p-0!">
          <main
            id="main"
            className="bg-background flex min-h-dvh flex-1 flex-col md:min-h-0 md:rounded-xl md:shadow-[var(--shadow-panel)] print:min-h-0 print:shadow-none!"
          >
            {children}
          </main>
        </div>
      </div>
    </ShellProvider>
  );
}

const WIDTHS = {
  narrow: 'max-w-2xl',
  default: 'max-w-5xl',
  wide: 'max-w-7xl',
};

/**
 * One screen inside the frame. The top bar holds the sidebar toggle and where
 * you are; the body holds the content at a readable width. The body fades in
 * on arrival, so moving between screens feels continuous.
 */
export function Page({
  crumbs,
  toolbar,
  width = 'default',
  children,
}: {
  /** Where the person is, as links. The last one is the current screen. */
  crumbs: ReactNode;
  /** Small actions for the whole screen, top right. */
  toolbar?: ReactNode;
  width?: keyof typeof WIDTHS;
  children: ReactNode;
}) {
  return (
    <>
      <header className="bg-background/85 sticky top-0 z-20 flex h-12 shrink-0 items-center gap-1 border-b px-2 backdrop-blur-md md:rounded-t-xl md:px-3 print:hidden">
        <SidebarTrigger />
        <div className="bg-border mx-1.5 hidden h-4 w-px md:block" />
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex min-w-0 items-center gap-1.5 text-[13px]">{crumbs}</ol>
        </nav>
        {toolbar ? <div className="flex shrink-0 items-center gap-1">{toolbar}</div> : null}
      </header>
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={transitions.page}
        className={cn(
          'mx-auto w-full flex-1 px-4 pt-8 pb-16 sm:px-6 md:px-10 md:pt-10 print:max-w-none print:p-0!',
          WIDTHS[width],
        )}
      >
        {children}
      </motion.div>
    </>
  );
}

/** One step in the breadcrumb. Pass a router Link as the child for earlier steps. */
export function Crumb({ children, current = false }: { children: ReactNode; current?: boolean }) {
  return (
    <li className="flex min-w-0 items-center gap-1.5">
      <span
        aria-current={current ? 'page' : undefined}
        className={cn(
          'truncate',
          current
            ? 'text-foreground font-medium'
            : 'text-muted-foreground hover:text-foreground [&_a]:outline-none [&_a]:focus-visible:underline',
        )}
      >
        {children}
      </span>
      {current ? null : (
        <span aria-hidden="true" className="text-faint-foreground/70">
          /
        </span>
      )}
    </li>
  );
}

/** The title block at the top of a screen's body, with its main actions. */
export function PageHeader({
  title,
  description,
  actions,
  meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** A line of small facts under the title: status, dates, IDs. */
  meta?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-foreground text-[22px] leading-tight font-semibold tracking-[-0.02em] text-balance">
          {title}
        </h1>
        {description ? (
          <p className="text-muted-foreground mt-1.5 max-w-prose text-sm leading-relaxed text-pretty">
            {description}
          </p>
        ) : null}
        {meta ? (
          <div className="text-muted-foreground mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
            {meta}
          </div>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/**
 * A titled block of content on a screen. Plain by default; `card` puts it on
 * a raised surface for a group of fields or facts.
 */
export function Section({
  title,
  description,
  actions,
  card = true,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  card?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    // `min-w-0` on the section and its card: as grid items they would otherwise grow to
    // their widest child, and a wide table would scroll the whole page at 360px.
    <section
      aria-labelledby={headingId}
      className={cn('grid min-w-0 content-start gap-3', className)}
    >
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id={headingId} className="text-sm font-semibold tracking-[-0.005em]">
            {title}
          </h2>
          {description ? (
            <p className="text-muted-foreground mt-0.5 text-[13px] leading-snug">{description}</p>
          ) : null}
        </div>
        {actions}
      </div>
      <div className={cn('min-w-0', card && 'bg-card shadow-raised rounded-lg')}>{children}</div>
    </section>
  );
}

/** Label and value pairs for facts about one record. */
export function DescriptionList({
  items,
}: {
  items: readonly { label: string; value: ReactNode }[];
}) {
  return (
    <dl className="divide-y">
      {items.map((item) => (
        <div
          key={item.label}
          className="grid grid-cols-[minmax(8rem,40%)_minmax(0,1fr)] gap-4 px-4 py-2.5"
        >
          <dt className="text-muted-foreground text-[13px]">{item.label}</dt>
          <dd className="min-w-0 text-[13px] font-medium wrap-anywhere">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
