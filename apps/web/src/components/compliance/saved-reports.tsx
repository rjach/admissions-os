import {
  Badge,
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FormMessage,
  formatIsoDate,
  Input,
  ListLoading,
  Section,
  todayIso,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, MoreHorizontal, Send } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { exportReport, markReportSubmitted } from '@/lib/compliance-actions';
import { complianceKeys, reportListQueryOptions } from '@/lib/compliance-api';
import { complianceFailureMessage } from '@/lib/compliance-errors';
import { REPORT_KIND_LABELS } from '@/lib/compliance-labels';
import { deliverCsv } from './csv-export';

const REFERENCE_MAX = 120;

interface SavedReport {
  id: string;
  kind: 'quarterly' | 'annual';
  periodStart: string;
  periodEnd: string;
  studentsSentCount: number;
  remittanceCount: number;
  submittedOn: string | null;
  createdBy: { name: string } | null;
  createdAt: string;
}

function titleOf(report: SavedReport): string {
  return `${REPORT_KIND_LABELS[report.kind]} report, ${formatIsoDate(report.periodStart)} to ${formatIsoDate(report.periodEnd)}`;
}

/** Reports saved so far, newest first, with export and "mark submitted". */
export function SavedReports() {
  const reports = useInfiniteQuery(reportListQueryOptions);
  const [submitting, setSubmitting] = useState<SavedReport | null>(null);
  const exporter = useMutation({
    mutationFn: (report: SavedReport) => exportReport(report.id),
    onSuccess: (file) => deliverCsv(file, 'Report downloaded'),
    onError: (error) =>
      toast.error(complianceFailureMessage(error, 'Could not export the report. Try again.')),
  });

  return (
    <Section
      title="Saved reports"
      description="A saved report keeps its figures as they were when saved."
    >
      {reports.isPending ? (
        <ListLoading rows={3} label="Loading saved reports" />
      ) : reports.isError ? (
        <ErrorState error={reports.error} onRetry={() => void reports.refetch()} />
      ) : reports.data.pages[0]?.items.length === 0 ? (
        <NoRecordsState
          title="No reports saved yet"
          description="Choose a period above, check the preview and save it. Then export it and mark it submitted once it is with the ministry."
        />
      ) : (
        <>
          <RecordList label="Saved reports">
            {reports.data.pages
              .flatMap((page) => page.items)
              .map((report) => (
                <RecordRow key={report.id} className="flex-wrap">
                  <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
                    <span className="text-sm font-medium">{titleOf(report)}</span>
                    <span className="text-muted-foreground text-xs">
                      {`${String(report.studentsSentCount)} students sent, ${String(report.remittanceCount)} remittances. Saved ${formatIsoDate(report.createdAt)}${report.createdBy ? ` by ${report.createdBy.name}` : ''}.`}
                    </span>
                  </div>
                  {report.submittedOn ? (
                    <Badge tone="success" dot>
                      {`Submitted ${formatIsoDate(report.submittedOn)}`}
                    </Badge>
                  ) : (
                    <Badge tone="neutral">Not marked submitted</Badge>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="quiet"
                        size="icon-sm"
                        aria-label={`Manage ${titleOf(report)}`}
                      >
                        <MoreHorizontal aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => exporter.mutate(report)}>
                        <Download aria-hidden="true" />
                        Export CSV
                      </DropdownMenuItem>
                      {report.submittedOn ? null : (
                        <DropdownMenuItem onSelect={() => setSubmitting(report)}>
                          <Send aria-hidden="true" />
                          Mark submitted
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </RecordRow>
              ))}
          </RecordList>
          <ShowMore {...reports} failedText="Could not load more reports. Try again." />
        </>
      )}
      {submitting ? (
        <MarkSubmittedDialog report={submitting} onClose={() => setSubmitting(null)} />
      ) : null}
    </Section>
  );
}

/** Records the day the report went to the ministry and the reference it was given. */
function MarkSubmittedDialog({ report, onClose }: { report: SavedReport; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [submittedOn, setSubmittedOn] = useState(todayIso());
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useLiveErrors<{ submittedOn?: string; reference?: string }>(
    {},
    errorsNow,
    [submittedOn, reference],
  );
  const mark = useMutation({
    mutationFn: () =>
      markReportSubmitted(report.id, { submittedOn, submissionReference: reference.trim() }),
    onSuccess: async () => {
      toast.success('Report marked submitted');
      await queryClient.invalidateQueries({ queryKey: complianceKeys.reports() });
      onClose();
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): { submittedOn?: string; reference?: string } {
    const next: { submittedOn?: string; reference?: string } = {};
    if (!submittedOn || submittedOn > todayIso())
      next.submittedOn = 'Choose the day it was submitted.';
    const trimmed = reference.trim();
    if (!trimmed) next.reference = 'Write the reference the ministry gave, or the letter number.';
    else if (trimmed.length > REFERENCE_MAX) next.reference = 'Keep the reference shorter.';
    return next;
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length === 0) mark.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !mark.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Mark as submitted</DialogTitle>
            <DialogDescription>
              {`${titleOf(report)}. This records that you submitted it; it does not send anything.`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Submitted on" error={errors.submittedOn}>
              <DatePicker value={submittedOn} onChange={setSubmittedOn} max={todayIso()} />
            </Field>
            <Field label="Reference" error={errors.reference}>
              <Input
                placeholder="Reference from the submission"
                autoComplete="off"
                spellCheck={false}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
              />
            </Field>
          </div>
          {mark.isError ? (
            <FormMessage>
              {complianceFailureMessage(mark.error, 'Could not record the submission. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={mark.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={mark.isPending}>
              {mark.isPending ? 'Saving' : 'Mark submitted'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
