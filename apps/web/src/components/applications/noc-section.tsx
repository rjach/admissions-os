import {
  NOC_GATED_STAGE,
  RecordNocBodySchema,
  type Application,
  type NocDocuments,
  type NocStatus,
  type RecordNocBody,
} from '@aos/shared';
import {
  Badge,
  Button,
  DatePicker,
  DescriptionList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  formatIsoDate,
  Input,
  Section,
  SegmentedControl,
  todayIso,
  toast,
  type DatePreset,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight, PencilLine } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { RecordList, RecordRow } from '@/components/record-list';
import { NoRecordsState } from '@/components/states';
import { recordNoc } from '@/lib/applications-actions';
import { ITEM_STATUS_LABELS, ITEM_STATUS_TONES } from '@/lib/document-labels';
import { documentTypeName } from '@/lib/document-type-names';
import { formatDateTime } from '@/lib/format';
import { NOC_RULE_CODE, nocFailureMessage } from '@/lib/visa-errors';
import { NOC_STATUS_LABELS, NOC_STATUS_TONES } from '@/lib/visa-labels';
import { useApplicationRefresh } from './use-application-refresh';

const PAST_PRESETS: readonly DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Yesterday', days: -1 },
];
const NOT_RECORDED = 'Not recorded';
const LINK_CLASS =
  'text-primary-ink inline-flex items-center gap-1 text-[13px] font-medium hover:underline';

/**
 * The NOC on an application (`docs/03-workflows.md`, step 7): its status,
 * dates and number, the documents the NOC application needs, and the way to
 * record it. The deposit stage waits for an issued NOC (`np.noc-before-payment`).
 */
export function NocSection({
  application,
  canManage,
}: {
  application: Application;
  canManage: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const { noc } = application;
  const action = canManage ? (
    <Button variant="secondary" size="sm" onClick={() => setRecording(true)}>
      <PencilLine aria-hidden="true" />
      {noc ? 'Update NOC' : 'Record NOC'}
    </Button>
  ) : null;

  return (
    <Section
      title="NOC"
      description={`The bank remits the deposit only after the No Objection Certificate is issued. Rule ${NOC_RULE_CODE}.`}
      actions={action}
    >
      <div className="grid gap-6">
        {noc ? (
          <DescriptionList
            items={[
              {
                label: 'Status',
                value: (
                  <Badge tone={NOC_STATUS_TONES[noc.status]} dot>
                    {NOC_STATUS_LABELS[noc.status]}
                  </Badge>
                ),
              },
              { label: 'Applied on', value: formatIsoDate(noc.appliedOn) },
              {
                label: 'Issued on',
                value: noc.issuedOn ? formatIsoDate(noc.issuedOn) : NOT_RECORDED,
              },
              { label: 'NOC number', value: noc.nocNumber ?? NOT_RECORDED },
              {
                label: 'Recorded',
                value: `${formatDateTime(noc.recordedAt)}, ${noc.recordedBy?.name ?? 'a former colleague'}`,
              },
            ]}
          />
        ) : (
          <p className="text-muted-foreground text-[13px]">
            {waitsForNoc(application)
              ? 'No NOC is recorded yet. The deposit cannot be recorded until the NOC is issued and recorded here.'
              : 'No NOC is recorded yet.'}
          </p>
        )}
        <NocDocumentList documents={application.nocDocuments} studentId={application.student.id} />
      </div>
      {recording ? (
        <RecordNocDialog application={application} onClose={() => setRecording(false)} />
      ) : null}
    </Section>
  );
}

function NocDocumentList({ documents, studentId }: { documents: NocDocuments; studentId: string }) {
  const documentsLink = (
    <Link to="/students/$studentId/documents" params={{ studentId }} className={LINK_CLASS}>
      Open the documents
      <ArrowRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
  if (!documents.checklistGenerated) {
    return (
      <NoRecordsState
        title="No checklist yet"
        description="The documents for the NOC application come from the student’s checklist. Build the checklist on the Documents tab first."
        action={documentsLink}
      />
    );
  }
  if (documents.items.length === 0 && documents.undetermined.length === 0) {
    return (
      <NoRecordsState
        title="No NOC documents on the checklist"
        description="The Nepal pack asks for no NOC documents with the facts recorded so far."
        action={documentsLink}
      />
    );
  }
  return (
    <div className="grid gap-3">
      <h3 className="text-[13px] font-medium">Documents for the NOC application</h3>
      <RecordList label="Documents for the NOC application">
        {documents.items.map((item) => (
          <RecordRow
            key={item.checklistItemId ?? item.documentType}
            className="flex-wrap sm:flex-nowrap"
          >
            <span className="min-w-0 flex-1 text-[13px]">
              {documentTypeName(item.documentType, item.nameEn)}
            </span>
            {item.status ? (
              <Badge tone={ITEM_STATUS_TONES[item.status]} dot>
                {ITEM_STATUS_LABELS[item.status]}
              </Badge>
            ) : (
              <Badge tone="neutral" dot>
                Not on the checklist yet
              </Badge>
            )}
          </RecordRow>
        ))}
        {documents.undetermined.map((rule) => (
          <RecordRow key={rule.ruleId} className="flex-wrap sm:flex-nowrap">
            <span className="min-w-0 flex-1 text-[13px]">
              {documentTypeName(rule.documentType)}
            </span>
            <Badge tone="warning" dot>
              Undecided: a fact is not recorded
            </Badge>
          </RecordRow>
        ))}
      </RecordList>
      {documentsLink}
    </div>
  );
}

interface NocErrors {
  appliedOn?: string;
  issuedOn?: string;
  nocNumber?: string;
}

function nocErrorsOf(draft: NocDraft, today: string): NocErrors {
  const errors: NocErrors = {};
  if (!draft.appliedOn || draft.appliedOn > today) {
    errors.appliedOn = 'Choose the day the NOC was applied for.';
  }
  if (draft.status === 'applied') return errors;
  if (!draft.issuedOn || draft.issuedOn > today) {
    errors.issuedOn = 'Choose the day the NOC was issued.';
  } else if (draft.appliedOn && draft.issuedOn < draft.appliedOn) {
    errors.issuedOn = 'The NOC cannot be issued before it was applied for.';
  }
  if (draft.nocNumber.trim() === '') errors.nocNumber = 'Write the NOC number as it is printed.';
  return errors;
}

interface NocDraft {
  status: NocStatus;
  appliedOn: string;
  issuedOn: string;
  nocNumber: string;
}

function bodyOf(draft: NocDraft): RecordNocBody | null {
  const parsed = RecordNocBodySchema.safeParse(
    draft.status === 'applied'
      ? { status: 'applied', appliedOn: draft.appliedOn }
      : {
          status: 'issued',
          appliedOn: draft.appliedOn,
          issuedOn: draft.issuedOn,
          nocNumber: draft.nocNumber,
        },
  );
  return parsed.success ? parsed.data : null;
}

/**
 * Records or corrects the NOC. Each save replaces the whole record. An NOC
 * the deposit relied on cannot go back to applied; the API says so.
 */
export function RecordNocDialog({
  application,
  onClose,
}: {
  application: Application;
  onClose: () => void;
}) {
  const refresh = useApplicationRefresh();
  const today = todayIso();
  const [draft, setDraft] = useState<NocDraft>(() => ({
    status: application.noc?.status ?? 'applied',
    appliedOn: application.noc?.appliedOn ?? '',
    issuedOn: application.noc?.issuedOn ?? '',
    nocNumber: application.noc?.nocNumber ?? '',
  }));
  const [errors, setErrors] = useLiveErrors<NocErrors>({}, errorsNow, [draft]);
  const save = useMutation({
    mutationFn: (body: RecordNocBody) => recordNoc(application.id, body),
    onSuccess: async (_, body) => {
      toast.success(
        body.status === 'issued' ? 'NOC recorded as issued' : 'NOC recorded as applied',
      );
      await refresh({ applicationId: application.id, studentId: application.student.id });
      onClose();
    },
  });
  const change = (next: Partial<NocDraft>) => setDraft((previous) => ({ ...previous, ...next }));

  /** The form's checks on what is on screen now. */
  function errorsNow(): NocErrors {
    return nocErrorsOf(draft, today);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const body = bodyOf(draft);
    if (body) save.mutate(body);
    else setErrors({ nocNumber: 'Keep the NOC number short, as it is printed.' });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{application.noc ? 'Update the NOC' : 'Record the NOC'}</DialogTitle>
            <DialogDescription>
              Record what the ministry has done so far. Saving replaces what was recorded before.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Status">
              <SegmentedControl<NocStatus>
                value={draft.status}
                onChange={(status) => change({ status })}
                options={[
                  { value: 'applied', label: NOC_STATUS_LABELS.applied },
                  { value: 'issued', label: NOC_STATUS_LABELS.issued },
                ]}
              />
            </Field>
            <Field label="Applied on" error={errors.appliedOn}>
              <DatePicker
                value={draft.appliedOn}
                onChange={(appliedOn) => change({ appliedOn })}
                max={today}
                presets={PAST_PRESETS}
              />
            </Field>
            {draft.status === 'issued' ? (
              <>
                <Field label="Issued on" error={errors.issuedOn}>
                  <DatePicker
                    value={draft.issuedOn}
                    onChange={(issuedOn) => change({ issuedOn })}
                    max={today}
                    {...(draft.appliedOn ? { min: draft.appliedOn } : {})}
                    presets={PAST_PRESETS}
                  />
                </Field>
                <Field
                  label="NOC number"
                  hint="As printed on the certificate."
                  error={errors.nocNumber}
                >
                  <Input
                    placeholder="Number on the certificate"
                    autoComplete="off"
                    value={draft.nocNumber}
                    onChange={(event) => change({ nocNumber: event.target.value })}
                  />
                </Field>
              </>
            ) : null}
          </div>
          {save.isError ? <FormMessage>{nocFailureMessage(save.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={save.isPending}>
              {save.isPending ? 'Saving' : 'Save NOC'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Whether the next stage of this application waits for an issued NOC. */
function waitsForNoc(application: Application): boolean {
  return (
    application.nextStages.some((stage) => stage === NOC_GATED_STAGE) &&
    application.noc?.status !== 'issued'
  );
}
