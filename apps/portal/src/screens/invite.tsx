import { Button, EmptyState } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useLayoutEffect, useState } from 'react';
import { AuthCard, AuthFrame } from '@/components/auth-card';
import { FormError, failedWith } from '@/components/form-error';
import { t } from '@/i18n/t';
import { NotFoundIllustration } from '@/illustrations';
import { inviteTokenFromFragment, organisationOfInvite } from '@/lib/invite-fragment';
import { portalAuth } from '@/lib/portal-api';
import { rememberOrganisation } from '@/lib/sign-in-place';
import { CodeStep, codeFailureMessage } from './code-step';

function InvalidInvite() {
  return (
    <AuthFrame>
      <EmptyState
        illustration={NotFoundIllustration}
        title={t('invite.invalid.title')}
        description={t('invite.invalid.description')}
        className="bg-background"
      />
    </AuthFrame>
  );
}

/**
 * `/invite#token=...`: the link staff passed on. Reads the token from the
 * fragment once, takes it out of the address and history before the first
 * paint, then sends a code to the email on record and checks it.
 */
export function InviteScreen() {
  const router = useRouter();
  const hash = useLocation({ select: (location) => location.hash });
  // Read once, on the first render: the address is cleaned right after.
  const [token] = useState(() => inviteTokenFromFragment(hash));

  useLayoutEffect(() => {
    if (hash) router.history.replace(router.state.location.pathname);
  }, [hash, router]);

  if (!token) return <InvalidInvite />;
  return <InviteSteps token={token} />;
}

function InviteSteps({ token }: { token: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const start = useMutation({ mutationFn: () => portalAuth.startInvite(token) });
  const verify = useMutation({
    mutationFn: (code: string) => portalAuth.verifyInvite({ token, code }),
    onSuccess: async () => {
      const organisationId = organisationOfInvite(token);
      if (organisationId) rememberOrganisation(organisationId);
      queryClient.clear();
      // The signed-in pages send a student without consent to /consent first.
      await navigate({ to: '/home', replace: true });
    },
  });

  if (failedWith(start.error, 'not_found') || failedWith(verify.error, 'not_found')) {
    return <InvalidInvite />;
  }

  if (start.data) {
    return (
      <CodeStep
        title={t('invite.code.title')}
        description={t('invite.code.description', { email: start.data.maskedEmail })}
        onSubmit={(code) => verify.mutate(code)}
        pending={verify.isPending}
        error={verify.error}
        onResend={() => {
          verify.reset();
          start.mutate();
        }}
        resendPending={start.isPending}
        resendError={start.error}
      />
    );
  }

  return (
    <AuthCard title={t('invite.start.title')} description={t('invite.start.description')}>
      <div className="grid gap-4">
        <FormError error={start.error} message={codeFailureMessage(start.error)} />
        <Button
          size="lg"
          className="w-full"
          pending={start.isPending}
          onClick={() => start.mutate()}
        >
          {start.isPending ? t('invite.start.sending') : t('invite.start.submit')}
        </Button>
      </div>
    </AuthCard>
  );
}
