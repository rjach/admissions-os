import { EmailSchema } from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Button,
  EmptyState,
  Field,
  FormMessage,
  Input,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { AuthCard, AuthFrame } from '@/components/auth-card';
import { FormError } from '@/components/form-error';
import { t } from '@/i18n/t';
import { NoAccessIllustration, NotFoundIllustration } from '@/illustrations';
import { isOrganisationId } from '@/lib/invite-fragment';
import { portalAuth } from '@/lib/portal-api';
import { rememberOrganisation } from '@/lib/sign-in-place';
import { CodeStep, codeFailureMessage } from './code-step';

export interface SignInNotice {
  /** The session ended: idle, or refused by the API. */
  ended?: boolean;
  /** The student signed out. */
  signedOut?: boolean;
}

function Notice({ notice }: { notice: SignInNotice }) {
  if (notice.ended) return <FormMessage tone="success">{t('signIn.ended')}</FormMessage>;
  if (notice.signedOut) return <FormMessage tone="success">{t('signIn.signedOut')}</FormMessage>;
  return null;
}

/** `/sign-in` with no organisation: the student needs their consultancy's link. */
export function NoSignInLinkScreen({ notice }: { notice: SignInNotice }) {
  return (
    <AuthFrame>
      <div className="grid gap-4">
        <Notice notice={notice} />
        <EmptyState
          illustration={NoAccessIllustration}
          title={t('signIn.noLink.title')}
          description={t('signIn.noLink.description')}
          className="bg-background"
        />
      </div>
    </AuthFrame>
  );
}

/**
 * `/sign-in/<orgId>`: the email, then a new six-digit code. The answer is the
 * same whether or not the email has an account, so the page says "if".
 */
export function SignInScreen({
  organisationId,
  notice,
}: {
  organisationId: string;
  notice: SignInNotice;
}) {
  if (!isOrganisationId(organisationId)) {
    return (
      <AuthFrame>
        <EmptyState
          illustration={NotFoundIllustration}
          title={t('signIn.badLink.title')}
          description={t('signIn.badLink.description')}
          className="bg-background"
        />
      </AuthFrame>
    );
  }
  return <SignInSteps organisationId={organisationId} notice={notice} />;
}

function SignInSteps({ organisationId, notice }: { organisationId: string; notice: SignInNotice }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useLiveErrors(false, emailInvalid, [email]);
  const start = useMutation({
    mutationFn: (address: string) => portalAuth.startSignIn({ organisationId, email: address }),
  });
  const verify = useMutation({
    mutationFn: (code: string) => portalAuth.verifySignIn({ organisationId, email, code }),
    onSuccess: async () => {
      rememberOrganisation(organisationId);
      queryClient.clear();
      await navigate({ to: '/home', replace: true });
    },
  });

  /** The check on what is on screen now. */
  function emailInvalid(): boolean {
    return !EmailSchema.safeParse(email).success;
  }

  function submitEmail(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const valid = !emailInvalid();
    setEmailError(!valid);
    if (valid) start.mutate(email.trim());
  }

  if (start.data) {
    return (
      <CodeStep
        title={t('signIn.code.title')}
        description={t('signIn.code.description', { email: email.trim() })}
        onSubmit={(code) => verify.mutate(code)}
        pending={verify.isPending}
        error={verify.error}
        onResend={() => {
          verify.reset();
          start.mutate(email.trim());
        }}
        resendPending={start.isPending}
        resendError={start.error}
      >
        <Button
          variant="link"
          onClick={() => {
            verify.reset();
            start.reset();
          }}
        >
          {t('signIn.code.otherEmail')}
        </Button>
      </CodeStep>
    );
  }

  return (
    <AuthCard title={t('signIn.email.title')} description={t('signIn.email.description')}>
      <form noValidate onSubmit={submitEmail} className="grid gap-4">
        <Notice notice={notice} />
        <Field
          label={t('signIn.email.label')}
          error={emailError ? t('signIn.email.invalid') : undefined}
        >
          <Input
            placeholder={FIELD_EXAMPLES.email}
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
        <FormError error={start.error} message={codeFailureMessage(start.error)} />
        <Button type="submit" size="lg" className="w-full" pending={start.isPending}>
          {start.isPending ? t('signIn.email.sending') : t('signIn.email.submit')}
        </Button>
      </form>
    </AuthCard>
  );
}
