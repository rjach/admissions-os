import { Button, FormMessage, useLiveErrors } from '@aos/ui';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { AuthCard } from '@/components/auth-card';
import { CodeField, isCompleteCode } from '@/components/code-field';
import { FormError, failedWith } from '@/components/form-error';
import { t } from '@/i18n/t';

/** What a failed code check or resend says. The API's text is never shown. */
export function codeFailureMessage(error: unknown): string | undefined {
  if (failedWith(error, 'unauthenticated')) return t('auth.code.wrong');
  if (failedWith(error, 'unavailable')) return t('auth.code.unavailable');
  if (failedWith(error, 'rate_limited')) return t('auth.code.tooMany');
  return undefined;
}

/**
 * The second sign-in step, shared by the invite and the sign-in link: the
 * six digits from the email, and a way to have a new code sent.
 */
export function CodeStep({
  title,
  description,
  onSubmit,
  pending,
  error,
  onResend,
  resendPending,
  resendError,
  children,
}: {
  title: string;
  description: string;
  onSubmit: (code: string) => void;
  pending: boolean;
  error: unknown;
  onResend: () => void;
  resendPending: boolean;
  resendError: unknown;
  /** Another way out, such as "Use a different email". */
  children?: ReactNode;
}) {
  const [code, setCode] = useState('');
  const [shapeError, setShapeError] = useLiveErrors(false, codeIncomplete, [code]);

  /** The check on what is on screen now. */
  function codeIncomplete(): boolean {
    return !isCompleteCode(code);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const incomplete = codeIncomplete();
    setShapeError(incomplete);
    if (!incomplete) onSubmit(code);
  }

  return (
    <AuthCard title={title} description={description}>
      <form noValidate onSubmit={submit} className="grid gap-4">
        <CodeField
          value={code}
          onChange={setCode}
          error={shapeError ? t('auth.code.invalid') : undefined}
        />
        <FormError error={error} message={codeFailureMessage(error)} />
        <Button type="submit" size="lg" className="w-full" pending={pending}>
          {pending ? t('auth.code.checking') : t('auth.code.submit')}
        </Button>
        <div className="grid justify-items-center gap-1 border-t pt-3">
          <Button variant="link" onClick={onResend} pending={resendPending}>
            {t('auth.code.resend')}
          </Button>
          {children}
        </div>
        {resendError ? (
          <FormMessage>{codeFailureMessage(resendError) ?? t('form.error.general')}</FormMessage>
        ) : null}
      </form>
    </AuthCard>
  );
}
