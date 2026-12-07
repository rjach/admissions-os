import { type ComplianceDateStatus, type DepositForm } from '@aos/shared';
import {
  Badge,
  Button,
  DescriptionList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  formatIsoDate,
  ListSkeleton,
  Section,
} from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { FilePlus2, History, Paperclip, PencilLine } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { depositHistoryQueryOptions, licenceHistoryQueryOptions } from '@/lib/compliance-api';
import {
  DATE_STATUS_LABELS,
  DATE_STATUS_TONES,
  DEPOSIT_FORM_LABELS,
} from '@/lib/compliance-labels';
import { formatDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { ComplianceFilesDialog, type FileSubject } from './compliance-files-dialog';
import { DepositDialog, LicenceDialog } from './licence-dialogs';

interface Licence {
  id: string;
  number: string;
  issuingBody: string;
  issuedOn: string;
  expiresOn: string;
  recordedBy: { name: string } | null;
}

interface Deposit {
  id: string;
  form: DepositForm;
  bank: string;
  reference: string;
  amountMinor: number;
  currency: string;
  depositedOn: string;
  expiresOn: string | null;
  recordedBy: { name: string } | null;
}

export interface OfficeCompliance {
  branch: { id: string; name: string };
  licence: Licence | null;
  licenceStatus: ComplianceDateStatus;
  deposit: Deposit | null;
  depositStatus: ComplianceDateStatus;
}

type OpenDialog =
  | { kind: 'licence'; mode: 'record' | 'correct' }
  | { kind: 'deposit'; mode: 'record' | 'correct' }
  | { kind: 'history'; of: 'licence' | 'deposit' }
  | { kind: 'files'; subject: FileSubject };

function StatusBadge({ status }: { status: ComplianceDateStatus }) {
  return (
    <Badge tone={DATE_STATUS_TONES[status]} dot>
      {DATE_STATUS_LABELS[status]}
    </Badge>
  );
}

function licenceFacts(licence: Licence) {
  return [
    { label: 'Number', value: licence.number },
    { label: 'Issuing body', value: licence.issuingBody },
    { label: 'Issued on', value: formatIsoDate(licence.issuedOn) },
    { label: 'Expires on', value: formatIsoDate(licence.expiresOn) },
  ];
}

function depositFacts(deposit: Deposit) {
  return [
    { label: 'Form', value: DEPOSIT_FORM_LABELS[deposit.form] },
    { label: 'Bank', value: deposit.bank },
    { label: 'Reference', value: deposit.reference },
    { label: 'Amount', value: formatMoney(deposit.amountMinor, deposit.currency) },
    { label: 'Deposited on', value: formatIsoDate(deposit.depositedOn) },
    {
      label: 'Expires on',
      value: deposit.expiresOn ? formatIsoDate(deposit.expiresOn) : 'No expiry date',
    },
  ];
}

/** One of the two blocks on an office card: the licence or the deposit. */
function RecordBlock({
  title,
  status,
  facts,
  emptyText,
  actions,
}: {
  title: string;
  status: ComplianceDateStatus;
  facts: { label: string; value: ReactNode }[] | null;
  emptyText: string;
  actions: ReactNode;
}) {
  return (
    <div className="grid content-start gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <h3 className="text-[13px] font-semibold">{title}</h3>
        <StatusBadge status={status} />
      </div>
      {facts ? (
        <DescriptionList items={facts} />
      ) : (
        <p className="text-muted-foreground px-4 text-[13px]">{emptyText}</p>
      )}
      <div className="flex flex-wrap gap-1 px-3 pb-3">{actions}</div>
    </div>
  );
}

/**
 * One office on `/compliance/licences`: its current licence and security
 * deposit, where each stands today, the history, and the files kept for the
 * licence, the deposit and the premises. Only the owner records or corrects.
 */
export function OfficeCard({
  office,
  canManage,
}: {
  office: OfficeCompliance;
  canManage: boolean;
}) {
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const { branch, licence, deposit } = office;
  const close = () => setDialog(null);

  const filesButton = (subject: FileSubject) => (
    <Button variant="quiet" size="sm" onClick={() => setDialog({ kind: 'files', subject })}>
      <Paperclip aria-hidden="true" />
      Files
    </Button>
  );

  return (
    <Section
      title={branch.name}
      actions={
        <Button
          variant="quiet"
          size="sm"
          onClick={() =>
            setDialog({
              kind: 'files',
              subject: {
                purpose: 'premises',
                subjectId: branch.id,
                title: `Premises files of ${branch.name}`,
              },
            })
          }
        >
          <Paperclip aria-hidden="true" />
          Premises files
        </Button>
      }
    >
      <div className="grid divide-y md:grid-cols-2 md:divide-x md:divide-y-0">
        <RecordBlock
          title="Licence"
          status={office.licenceStatus}
          facts={licence ? licenceFacts(licence) : null}
          emptyText="No licence recorded for this office."
          actions={
            <>
              {canManage ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setDialog({ kind: 'licence', mode: 'record' })}
                >
                  <FilePlus2 aria-hidden="true" />
                  {licence ? 'Record renewal' : 'Record licence'}
                </Button>
              ) : null}
              {canManage && licence ? (
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => setDialog({ kind: 'licence', mode: 'correct' })}
                >
                  <PencilLine aria-hidden="true" />
                  Correct
                </Button>
              ) : null}
              {licence ? (
                <>
                  {filesButton({
                    purpose: 'licence',
                    subjectId: licence.id,
                    title: `Licence files of ${branch.name}`,
                  })}
                  <Button
                    variant="quiet"
                    size="sm"
                    onClick={() => setDialog({ kind: 'history', of: 'licence' })}
                  >
                    <History aria-hidden="true" />
                    History
                  </Button>
                </>
              ) : null}
            </>
          }
        />
        <RecordBlock
          title="Security deposit"
          status={office.depositStatus}
          facts={deposit ? depositFacts(deposit) : null}
          emptyText="No security deposit recorded for this office."
          actions={
            <>
              {canManage ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setDialog({ kind: 'deposit', mode: 'record' })}
                >
                  <FilePlus2 aria-hidden="true" />
                  {deposit ? 'Record new deposit' : 'Record deposit'}
                </Button>
              ) : null}
              {canManage && deposit ? (
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => setDialog({ kind: 'deposit', mode: 'correct' })}
                >
                  <PencilLine aria-hidden="true" />
                  Correct
                </Button>
              ) : null}
              {deposit ? (
                <>
                  {filesButton({
                    purpose: 'deposit',
                    subjectId: deposit.id,
                    title: `Deposit files of ${branch.name}`,
                  })}
                  <Button
                    variant="quiet"
                    size="sm"
                    onClick={() => setDialog({ kind: 'history', of: 'deposit' })}
                  >
                    <History aria-hidden="true" />
                    History
                  </Button>
                </>
              ) : null}
            </>
          }
        />
      </div>
      <OfficeDialog office={office} dialog={dialog} canManage={canManage} onClose={close} />
    </Section>
  );
}

function OfficeDialog({
  office,
  dialog,
  canManage,
  onClose,
}: {
  office: OfficeCompliance;
  dialog: OpenDialog | null;
  canManage: boolean;
  onClose: () => void;
}) {
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'licence':
      return (
        <LicenceDialog
          branch={office.branch}
          licence={office.licence}
          mode={dialog.mode}
          onClose={onClose}
        />
      );
    case 'deposit':
      return (
        <DepositDialog
          branch={office.branch}
          deposit={office.deposit}
          mode={dialog.mode}
          onClose={onClose}
        />
      );
    case 'history':
      return <HistoryDialog branch={office.branch} of={dialog.of} onClose={onClose} />;
    case 'files':
      return (
        <ComplianceFilesDialog subject={dialog.subject} canUpload={canManage} onClose={onClose} />
      );
  }
}

function HistoryDialog({
  branch,
  of,
  onClose,
}: {
  branch: { id: string; name: string };
  of: 'licence' | 'deposit';
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {of === 'licence'
              ? `Licence history of ${branch.name}`
              : `Deposit history of ${branch.name}`}
          </DialogTitle>
          <DialogDescription>
            Every record kept for this office, newest first. A renewal keeps the earlier record.
          </DialogDescription>
        </DialogHeader>
        {of === 'licence' ? (
          <LicenceHistory branchId={branch.id} />
        ) : (
          <DepositHistory branchId={branch.id} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function replacedText(replacedAt: string | null, recordedBy: { name: string } | null): string {
  const by = recordedBy ? `Recorded by ${recordedBy.name}. ` : '';
  return replacedAt ? `${by}Replaced on ${formatDate(replacedAt)}.` : `${by}Current.`;
}

function LicenceHistory({ branchId }: { branchId: string }) {
  const history = useInfiniteQuery(licenceHistoryQueryOptions(branchId));
  if (history.isPending) return <ListSkeleton rows={2} label="Loading the history" />;
  if (history.isError) {
    return <ErrorState error={history.error} onRetry={() => void history.refetch()} />;
  }
  const items = history.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <NoRecordsState
        title="No licences recorded"
        description="Licences recorded for this office appear here."
      />
    );
  }
  return (
    <>
      <RecordList label="Licence history">
        {items.map((licence) => (
          <RecordRow key={licence.id} className="grid gap-0.5">
            <span className="text-[13px] font-medium">{licence.number}</span>
            <span className="text-muted-foreground tabular text-xs">
              {`${formatIsoDate(licence.issuedOn)} to ${formatIsoDate(licence.expiresOn)}`}
            </span>
            <span className="text-muted-foreground text-xs">
              {replacedText(licence.replacedAt, licence.recordedBy)}
            </span>
          </RecordRow>
        ))}
      </RecordList>
      <ShowMore {...history} failedText="Could not load more of the history. Try again." />
    </>
  );
}

function DepositHistory({ branchId }: { branchId: string }) {
  const history = useInfiniteQuery(depositHistoryQueryOptions(branchId));
  if (history.isPending) return <ListSkeleton rows={2} label="Loading the history" />;
  if (history.isError) {
    return <ErrorState error={history.error} onRetry={() => void history.refetch()} />;
  }
  const items = history.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <NoRecordsState
        title="No deposits recorded"
        description="Deposits recorded for this office appear here."
      />
    );
  }
  return (
    <>
      <RecordList label="Deposit history">
        {items.map((deposit) => (
          <RecordRow key={deposit.id} className="grid gap-0.5">
            <span className="text-[13px] font-medium">
              {`${DEPOSIT_FORM_LABELS[deposit.form]}, ${formatMoney(deposit.amountMinor, deposit.currency)}`}
            </span>
            <span className="text-muted-foreground tabular text-xs">
              {deposit.expiresOn
                ? `${formatIsoDate(deposit.depositedOn)} to ${formatIsoDate(deposit.expiresOn)}`
                : `From ${formatIsoDate(deposit.depositedOn)}, no expiry date`}
            </span>
            <span className="text-muted-foreground text-xs">
              {replacedText(deposit.replacedAt, deposit.recordedBy)}
            </span>
          </RecordRow>
        ))}
      </RecordList>
      <ShowMore {...history} failedText="Could not load more of the history. Try again." />
    </>
  );
}
