import { PORTAL_TEXT_MAX_LENGTH, type DATA_REQUEST_KINDS, type PortalPrivacy } from '@aos/shared';
import {
  Button,
  buttonVariants,
  ConfirmDialog,
  Field,
  FormMessage,
  Select,
  Textarea,
} from '@aos/ui';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Download, ShieldOff } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { FormError, failedWith } from '@/components/form-error';
import { PortalPage, PortalSection } from '@/components/portal-page';
import { t } from '@/i18n/t';
import { formatDate } from '@/lib/format';
import { portalChanges, portalKeys, privacyQuery } from '@/lib/portal-api';

type RequestKind = (typeof DATA_REQUEST_KINDS)[number];

const KIND_OPTIONS: readonly { value: RequestKind; label: string }[] = [
  { value: 'correction', label: t('privacy.request.kind.correction') },
  { value: 'deletion', label: t('privacy.request.kind.deletion') },
];

/** The download's file name: no name, number or other personal detail in it. */
const EXPORT_FILE_PREFIX = 'student-portal-data-';
const DAY_LENGTH = 10;

/**
 * `/privacy`: what the consultancy holds, a copy of it to download, requests
 * to correct or delete, and withdrawing consent with what that stops.
 */
export function PrivacyScreen() {
  const { data: privacy } = useSuspenseQuery(privacyQuery);
  return (
    <PortalPage title={t('privacy.title')} description={t('privacy.description')}>
      <Held held={privacy.held} />
      <DownloadData />
      <ConsentBlock consent={privacy.consent} />
      <RequestForm openRequests={privacy.openRequests} />
    </PortalPage>
  );
}

function Held({ held }: { held: PortalPrivacy['held'] }) {
  const rows = [
    [t('privacy.held.contact'), t('privacy.held.yes')],
    [
      t('privacy.held.profile'),
      held.profile ? t('privacy.held.profile.yes') : t('privacy.held.profile.no'),
    ],
    [t('privacy.held.checklistItems'), held.checklistItems],
    [t('privacy.held.documents'), held.documents],
    [t('privacy.held.agreements'), held.agreements],
    [t('privacy.held.invoices'), held.invoices],
    [t('privacy.held.receipts'), held.receipts],
    [t('privacy.held.applications'), held.applications],
    [t('privacy.held.messages'), held.messages],
    [t('privacy.held.dataRequests'), held.dataRequests],
  ] as const;
  return (
    <PortalSection title={t('privacy.held')}>
      <dl className="divide-y">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 px-4 py-2.5 text-[13px]">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </PortalSection>
  );
}

/** Hands the export to the browser as a file, then lets the memory go. */
function saveAsFile(content: unknown, exportedAt: string) {
  const blob = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${EXPORT_FILE_PREFIX}${exportedAt.slice(0, DAY_LENGTH)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

function DownloadData() {
  const download = useMutation({
    mutationFn: portalChanges.exportData,
    onSuccess: (data) => saveAsFile(data, data.exportedAt),
  });
  return (
    <PortalSection title={t('privacy.download')} description={t('privacy.download.description')}>
      <div className="grid gap-3 p-4">
        <FormError error={download.error} />
        {download.isSuccess ? (
          <FormMessage tone="success">{t('privacy.download.done')}</FormMessage>
        ) : null}
        <Button
          variant="secondary"
          className="justify-self-start"
          pending={download.isPending}
          onClick={() => download.mutate()}
        >
          <Download aria-hidden="true" />
          {download.isPending ? t('privacy.download.pending') : t('privacy.download')}
        </Button>
      </div>
    </PortalSection>
  );
}

function ConsentBlock({ consent }: { consent: PortalPrivacy['consent'] }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const withdraw = useMutation({
    mutationFn: portalChanges.withdrawConsent,
    onSuccess: () => setConfirming(false),
    onSettled: () =>
      Promise.all(
        [portalKeys.privacy, portalKeys.me, portalKeys.home].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
  const standing = consent !== null && consent.withdrawnAt === null;

  return (
    <PortalSection title={t('privacy.consent')}>
      <div className="grid gap-3 p-4 text-[13px] leading-snug">
        {consent ? (
          <>
            <p>
              {t('privacy.consent.given', {
                date: formatDate(consent.acceptedAt),
                version: consent.noticeVersion,
              })}
            </p>
            <p>
              {consent.aiReadingAccepted ? t('privacy.consent.ai.yes') : t('privacy.consent.ai.no')}
            </p>
            {consent.withdrawnAt ? (
              <p className="font-medium">
                {t('privacy.consent.withdrawn', { date: formatDate(consent.withdrawnAt) })}
              </p>
            ) : null}
          </>
        ) : (
          <p>{t('privacy.consent.none')}</p>
        )}
        {withdraw.isSuccess ? (
          <FormMessage tone="success">{t('privacy.withdraw.done')}</FormMessage>
        ) : null}
        {standing ? (
          <Button
            variant="destructive-ghost"
            className="justify-self-start"
            onClick={() => {
              withdraw.reset();
              setConfirming(true);
            }}
          >
            <ShieldOff aria-hidden="true" />
            {t('privacy.withdraw')}
          </Button>
        ) : (
          <Link
            to="/consent"
            className={buttonVariants({ variant: 'secondary', className: 'justify-self-start' })}
          >
            {t('privacy.consent.give')}
          </Link>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="destructive"
        icon={<ShieldOff />}
        title={t('privacy.withdraw.title')}
        description={t('privacy.withdraw.description')}
        confirmLabel={t('privacy.withdraw')}
        pendingLabel={t('privacy.withdraw.pending')}
        cancelLabel={t('action.cancel')}
        pending={withdraw.isPending}
        onConfirm={() => withdraw.mutate()}
      >
        <FormError
          error={withdraw.error}
          message={failedWith(withdraw.error, 'conflict') ? t('privacy.withdraw.none') : undefined}
        />
      </ConfirmDialog>
    </PortalSection>
  );
}

function RequestForm({ openRequests }: { openRequests: PortalPrivacy['openRequests'] }) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<RequestKind | ''>('');
  const [details, setDetails] = useState('');
  const [errors, setErrors] = useState<{ kind?: string; details?: string }>({});
  const send = useMutation({
    mutationFn: portalChanges.requestDataChange,
    onSuccess: async () => {
      setKind('');
      setDetails('');
      await queryClient.invalidateQueries({ queryKey: portalKeys.privacy });
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: { kind?: string; details?: string } = {};
    if (kind === '') found.kind = t('privacy.request.kind.required');
    if (details.trim() === '') found.details = t('form.required');
    else if (details.trim().length > PORTAL_TEXT_MAX_LENGTH) {
      found.details = t('help.tooLong', { max: PORTAL_TEXT_MAX_LENGTH });
    }
    setErrors(found);
    if (kind !== '' && !found.details) send.mutate({ kind, details: details.trim() });
  }

  return (
    <PortalSection title={t('privacy.request')} description={t('privacy.request.description')}>
      <div className="grid gap-4 p-4">
        {openRequests.length > 0 ? (
          <div className="grid gap-2">
            <h3 className="text-[13px] font-medium">{t('privacy.open')}</h3>
            <ul className="grid gap-2">
              {openRequests.map((request) => (
                <li
                  key={request.id}
                  className="bg-muted/60 grid gap-1 rounded-md px-3 py-2 text-[13px]"
                >
                  <p className="font-medium">
                    {t('privacy.open.item', {
                      kind: t(`privacy.request.kind.${request.kind}`),
                      date: formatDate(request.createdAt),
                    })}
                  </p>
                  <p className="text-muted-foreground break-words whitespace-pre-wrap">
                    {request.details}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <form noValidate onSubmit={submit} className="grid gap-4">
          <Field label={t('privacy.request.kind')} error={errors.kind}>
            <Select
              value={kind}
              onChange={setKind}
              options={KIND_OPTIONS}
              placeholder={t('profile.choose')}
            />
          </Field>
          <Field
            label={t('privacy.request.details')}
            hint={t('privacy.request.details.hint')}
            error={errors.details}
          >
            <Textarea value={details} onChange={(event) => setDetails(event.target.value)} />
          </Field>
          <FormError
            error={send.error}
            message={failedWith(send.error, 'conflict') ? t('privacy.request.tooMany') : undefined}
          />
          {send.isSuccess && details === '' ? (
            <FormMessage tone="success">{t('privacy.request.sent')}</FormMessage>
          ) : null}
          <Button type="submit" className="justify-self-start" pending={send.isPending}>
            {send.isPending ? t('privacy.request.pending') : t('privacy.request.submit')}
          </Button>
        </form>
      </div>
    </PortalSection>
  );
}
