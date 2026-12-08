import { Logo } from '@aos/ui';
import type { ReactNode } from 'react';
import { t } from '@/i18n/t';

/**
 * The frame of every signed-out page: the name at the top, one block in the
 * middle, and the line about shared phones beneath it. Mobile first; no
 * motion library.
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="bg-frame flex min-h-dvh flex-col">
      <header className="flex h-14 items-center px-4 sm:px-8">
        <Logo product={t('app.name')} />
      </header>
      <main className="flex flex-1 justify-center px-4 pt-[6vh] pb-12">
        <div className="w-full max-w-[25rem]">
          {children}
          <p className="text-faint-foreground mt-6 text-center text-xs leading-relaxed">
            {t('auth.footer')}
          </p>
        </div>
      </main>
    </div>
  );
}

/** One sign-in step: a title, a line on what happens, and a short form, in a card. */
export function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <AuthFrame>
      <div className="bg-background shadow-overlay rounded-2xl p-5 sm:p-8">
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
        <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{description}</p>
        <div className="mt-6">{children}</div>
      </div>
    </AuthFrame>
  );
}
