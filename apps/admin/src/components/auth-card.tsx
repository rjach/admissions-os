import { AuthLayout } from '@aos/ui';
import type { ReactNode, SubmitEvent } from 'react';

/** Every sign-in step: the admin frame, one short form, and the safety line beneath it. */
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
    <AuthLayout
      title={title}
      description={description}
      product="Admin"
      footer="Admin access is logged. Every change is kept in the admin audit log with your name."
    >
      <form noValidate onSubmit={onSubmit} className="grid gap-4">
        {children}
      </form>
    </AuthLayout>
  );
}

export const CODE_PATTERN = /^\d{6}$/;
