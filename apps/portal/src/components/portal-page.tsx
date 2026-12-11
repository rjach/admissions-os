import { Skeleton } from '@aos/ui';
import { useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ErrorState } from '@/components/states';
import { t } from '@/i18n/t';

/**
 * One portal page: a title, a line on what it is for, then the content, at a
 * width a phone reads in one column. No motion library: the portal's first
 * download must stay small.
 */
export function PortalPage({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  /** Small actions for the whole page, such as Print. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-6 pb-10 sm:px-6 md:pt-10 print:max-w-none print:p-0">
      <div className="mb-6 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-balance">
            {title}
          </h1>
          {description ? (
            <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed text-pretty">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="flex shrink-0 gap-2 print:hidden">{actions}</div> : null}
      </div>
      <div className="grid gap-8">{children}</div>
    </div>
  );
}

/** A titled block on a page, on a raised card unless `card` is false. */
export function PortalSection({
  title,
  description,
  card = true,
  children,
}: {
  title: string;
  description?: string;
  card?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="grid content-start gap-3 break-inside-avoid">
      <div>
        <h2 className="text-[15px] font-semibold tracking-[-0.005em]">{title}</h2>
        {description ? (
          <p className="text-muted-foreground mt-0.5 text-[13px] leading-snug">{description}</p>
        ) : null}
      </div>
      {card ? (
        <div className="bg-card shadow-raised rounded-lg print:shadow-none">{children}</div>
      ) : (
        children
      )}
    </section>
  );
}

/**
 * A page while its data loads: the title block, then blocks in the shape of
 * the content, so nothing moves when the data arrives.
 *
 * @param blocks - The heights of the content blocks, as Tailwind classes
 */
export function PageSkeleton({ blocks = ['h-40', 'h-64'] }: { blocks?: readonly string[] }) {
  return (
    <div
      role="status"
      aria-label={t('loading.page')}
      className="mx-auto w-full max-w-2xl px-4 pt-6 pb-10 sm:px-6 md:pt-10"
    >
      <div className="mb-6 grid gap-2.5">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-72 max-w-full opacity-70" />
      </div>
      <div className="grid gap-8">
        {blocks.map((height, index) => (
          <Skeleton key={index} className={`${height} rounded-lg`} />
        ))}
      </div>
    </div>
  );
}

/** A page whose data failed to load. Retrying runs the page's loader again. */
export function PageError({ error }: { error: unknown }) {
  const router = useRouter();
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-6 pb-10 sm:px-6 md:pt-10">
      <ErrorState error={error} onRetry={() => void router.invalidate()} />
    </div>
  );
}
