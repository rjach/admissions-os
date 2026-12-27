import { PersonNameSchema, type PortalAgreement } from '@aos/shared';
import { Badge, Button, Field, FormMessage, Input } from '@aos/ui';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { FormError, failedWith } from '@/components/form-error';
import { PortalPage, PortalSection } from '@/components/portal-page';
import { NoRecordsState } from '@/components/states';
import { Tick } from '@/components/tick';
import { t } from '@/i18n/t';
import { formatDate } from '@/lib/format';
import { meQuery } from '@/lib/me-query';
import { agreementQuery, portalChanges, portalKeys } from '@/lib/portal-api';

type Agreement = NonNullable<PortalAgreement['agreement']>;

/**
 * `/agreement`: the service agreement the consultancy sent. The student reads
 * it and signs by typing their full name and ticking that they read it. Once
 * signed, the page is the printable signed copy.
 */
export function AgreementScreen() {
  const { data: me } = useSuspenseQuery(meQuery);
  const { data } = useSuspenseQuery(agreementQuery);
  const agreement = data.agreement;
  const signed = agreement?.status === 'signed';

  return (
    <PortalPage
      title={t('agreement.title')}
      description={t('agreement.description', { organisation: me.organisationName })}
      actions={
        signed ? (
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer aria-hidden="true" />
            {t('action.print')}
          </Button>
        ) : undefined
      }
    >
      {agreement ? (
        <>
          <AgreementText agreement={agreement} />
          {signed ? <SignatureBlock agreement={agreement} /> : <SignForm agreement={agreement} />}
        </>
      ) : (
        <NoRecordsState
          title={t('agreement.empty.title')}
          description={t('agreement.empty.description')}
        />
      )}
    </PortalPage>
  );
}

function AgreementText({ agreement }: { agreement: Agreement }) {
  return (
    <PortalSection
      title={t('agreement.text')}
      description={
        agreement.sentAt
          ? t('agreement.meta', { version: agreement.version, date: formatDate(agreement.sentAt) })
          : t('agreement.metaNoDate', { version: agreement.version })
      }
    >
      {/* Plain text from the consultancy's template: shown as text, never as markup. */}
      <div className="p-4 text-sm leading-relaxed break-words whitespace-pre-wrap sm:p-6">
        {agreement.text}
      </div>
    </PortalSection>
  );
}

function SignatureBlock({ agreement }: { agreement: Agreement }) {
  if (!agreement.signedName || !agreement.signedAt) {
    return <FormMessage tone="success">{t('agreement.signed.paper')}</FormMessage>;
  }
  return (
    <section className="grid gap-2 border-t-2 pt-4 break-inside-avoid">
      <div className="flex items-center gap-2">
        <h2 className="text-[15px] font-semibold">{t('agreement.signed.title')}</h2>
        <Badge tone="success" dot className="print:hidden">
          {t('agreement.signed.title')}
        </Badge>
      </div>
      <p className="text-sm">{t('agreement.signature.name', { name: agreement.signedName })}</p>
      <p className="text-sm">
        {t('agreement.signature.date', { date: formatDate(agreement.signedAt) })}
      </p>
      <p className="text-muted-foreground text-[13px]">{t('agreement.signature.method')}</p>
    </section>
  );
}

function SignForm({ agreement }: { agreement: Agreement }) {
  const queryClient = useQueryClient();
  const [typedName, setTypedName] = useState('');
  const [confirmRead, setConfirmRead] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const nameValid = PersonNameSchema.safeParse(typedName).success;

  const sign = useMutation({
    mutationFn: () => portalChanges.signAgreement(agreement.id, typedName.trim()),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: portalKeys.agreement }),
        queryClient.invalidateQueries({ queryKey: portalKeys.home }),
      ]),
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (nameValid && confirmRead) sign.mutate();
  }

  return (
    <PortalSection title={t('agreement.sign.title')} description={t('agreement.sign.description')}>
      <form noValidate onSubmit={submit} className="grid gap-4 p-4 sm:p-6">
        <Field
          label={t('agreement.sign.name')}
          error={attempted && !nameValid ? t('form.required') : undefined}
        >
          <Input
            placeholder={t('agreement.sign.placeholder')}
            autoComplete="name"
            value={typedName}
            onChange={(event) => setTypedName(event.target.value)}
          />
        </Field>
        <Tick
          checked={confirmRead}
          onChange={setConfirmRead}
          label={t('agreement.sign.read')}
          error={attempted && !confirmRead ? t('agreement.sign.readRequired') : undefined}
        />
        {failedWith(sign.error, 'conflict') || failedWith(sign.error, 'not_found') ? (
          <FormMessage>{t('agreement.sign.conflict')}</FormMessage>
        ) : (
          <FormError error={sign.error} />
        )}
        <Button type="submit" size="lg" pending={sign.isPending}>
          {sign.isPending ? t('agreement.sign.pending') : t('agreement.sign.submit')}
        </Button>
      </form>
    </PortalSection>
  );
}
