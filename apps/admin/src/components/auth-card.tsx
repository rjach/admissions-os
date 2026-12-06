import type { SubmitEvent, ReactNode } from 'react';
import { LogoMark } from '@/icons';

/** The single centred card every sign-in step uses. */
export function AuthCard({
  title,
  description,
  onSubmit,
  children,
}: {
  title: string;
  description: string;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-8">
      <form
        noValidate
        onSubmit={onSubmit}
        className="bg-card w-full max-w-sm space-y-4 rounded-lg border p-6"
      >
        <LogoMark aria-hidden="true" className="text-primary size-8" />
        <div>
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{description}</p>
        </div>
        {children}
      </form>
    </main>
  );
}

export const CODE_PATTERN = /^\d{6}$/;
