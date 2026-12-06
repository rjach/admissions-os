import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Logo } from '../brand/logo';
import { transitions } from '../motion';

/**
 * The frame of every signed-out screen: the name top left, one short form in
 * the middle, and a quiet line about what keeps the account safe.
 */
export function AuthLayout({
  title,
  description,
  product,
  footer,
  children,
}: {
  title: string;
  description: ReactNode;
  product?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="bg-frame relative flex min-h-dvh flex-col overflow-hidden">
      <div
        aria-hidden="true"
        className="auth-glow pointer-events-none absolute inset-x-0 top-0 h-[28rem]"
      />
      <header className="relative flex h-16 items-center px-5 sm:px-8">
        <Logo {...(product ? { product } : {})} />
      </header>
      <main className="relative flex flex-1 items-start justify-center px-4 pt-[8vh] pb-16 sm:items-center sm:pt-0">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={transitions.page}
          className="w-full max-w-[25rem]"
        >
          <div className="bg-background shadow-overlay rounded-2xl p-6 sm:p-8">
            <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
            <p className="text-muted-foreground mt-1.5 text-sm leading-relaxed">{description}</p>
            <div className="mt-6">{children}</div>
          </div>
          {footer ? (
            <div className="text-faint-foreground mt-6 text-center text-xs leading-relaxed">
              {footer}
            </div>
          ) : null}
        </motion.div>
      </main>
    </div>
  );
}
