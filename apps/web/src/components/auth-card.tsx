import { AuthLayout } from '@aos/ui';
import type { ReactNode } from 'react';

/** The frame of every signed-out screen: the logo, a title, one form, and the safety line beneath it. */
export function AuthCard(props: { title: string; description: string; children: ReactNode }) {
  return (
    <AuthLayout
      title={props.title}
      description={props.description}
      footer="Every sign-in needs a code from your authenticator app. Student documents are encrypted and every view is logged."
    >
      {props.children}
    </AuthLayout>
  );
}
