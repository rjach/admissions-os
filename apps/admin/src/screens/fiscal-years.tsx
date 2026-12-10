import {
  Badge,
  Button,
  Crumb,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  ListSkeleton,
  Page,
  PageHeader,
  toast,
} from '@aos/ui';
import {
  formatPlatformDocumentNumber,
  isFiscalYearLabel,
  nextFiscalYearLabel,
  type FiscalYear,
} from '@aos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CalendarPlus } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { FormError, issueFor } from '@/components/form-error';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState, NoRecordsState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { billingChanges, billingKeys, fiscalYearsQuery } from '@/lib/billing-api';

const EXPLANATION =
  'Invoice and credit note numbers restart at 1 in each Nepali fiscal year. Start the new year here by hand when it begins: the product has no sourced Nepali calendar to do it for you.';

interface YearRow {
  label: string;
  current: boolean;
  nextInvoice: number | null;
  nextCreditNote: number | null;
}

/** One row per fiscal year, with the next number of each series, in the order the API sends. */
function byYear(series: readonly FiscalYear[]): YearRow[] {
  const rows = new Map<string, YearRow>();
  for (const item of series) {
    const row = rows.get(item.fiscalYearLabel) ?? {
      label: item.fiscalYearLabel,
      current: false,
      nextInvoice: null,
      nextCreditNote: null,
    };
    row.current ||= item.current;
    if (item.kind === 'invoice') row.nextInvoice = item.nextNumber;
    else row.nextCreditNote = item.nextNumber;
    rows.set(item.fiscalYearLabel, row);
  }
  return [...rows.values()];
}

/**
 * The year after the latest one started, the only one the API accepts. Labels
 * of one form (`2083/84`) sort as text in year order.
 *
 * @returns The next label, or null when no year has been started
 */
export function nextYearAfter(rows: readonly YearRow[]): string | null {
  const latest = rows
    .map((row) => row.label)
    .sort()
    .at(-1);
  return latest ? nextFiscalYearLabel(latest) : null;
}

/**
 * The API's refusal of the year typed (already started, or not the next one):
 * a conflict with an issue on `fiscal_year`. Its message is a plain sentence
 * naming the year that can start, so it is shown under the field as it is.
 */
function fiscalYearRefusal(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || error.code !== 'conflict') return undefined;
  const onYear = error.issues?.some((issue) => issue.path === 'fiscal_year') ?? false;
  return onYear ? error.message : undefined;
}

function StartDialog({
  suggestedLabel,
  onClose,
}: {
  /** The year after the latest one, filled in; null before any year is started. */
  suggestedLabel: string | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [label, setLabel] = useState(suggestedLabel ?? '');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const start = useMutation({
    mutationFn: billingChanges.startFiscalYear,
    onSuccess: async (result) => {
      toast.success(`Fiscal year ${result.fiscalYearLabel} started`, {
        description: 'New invoices and credit notes are numbered from 1 in this year.',
      });
      close();
      await queryClient.invalidateQueries({ queryKey: billingKeys.fiscalYears });
    },
  });

  function close() {
    onClose();
  }

  const refusal = fiscalYearRefusal(start.error);

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (!isFiscalYearLabel(label.trim()) || reasonError(reason)) return;
    start.mutate({ label: label.trim(), reason });
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !start.isPending && close()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Start a fiscal year</DialogTitle>
            <DialogDescription>
              The current year’s numbers stop. Every invoice and credit note issued from now is
              numbered in the new year, from 1. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <Field
            label="Fiscal year"
            hint="As written in Nepal: the year and the last two digits of the next, such as 2083/84."
            error={
              (checked && !isFiscalYearLabel(label.trim())
                ? 'Write it as 2083/84: a year, a slash and the next year’s last two digits'
                : undefined) ??
              refusal ??
              issueFor(start.error, 'body.label')
            }
          >
            <Input
              autoComplete="off"
              inputMode="numeric"
              placeholder="2083/84"
              className="tabular"
              maxLength={7}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </Field>
          <ReasonField
            value={reason}
            onChange={setReason}
            error={
              (checked ? reasonError(reason) : undefined) ?? issueFor(start.error, 'body.reason')
            }
            placeholder="For example: new fiscal year began today"
          />
          {refusal ? null : <FormError error={start.error} />}
          <DialogFooter>
            <Button variant="secondary" onClick={close} disabled={start.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={start.isPending}>
              {start.isPending ? 'Starting' : 'Start fiscal year'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const nextNumber = (kind: 'invoice' | 'credit_note', label: string, sequence: number | null) =>
  sequence === null ? 'Not started' : formatPlatformDocumentNumber(kind, label, sequence);

/** The numbering series of our invoices and credit notes, one per fiscal year. */
export function FiscalYearsScreen({ canStart }: { canStart: boolean }) {
  const years = useQuery(fiscalYearsQuery);
  const [starting, setStarting] = useState(false);
  const rows = years.data ? byYear(years.data.items) : [];
  const startButton = canStart ? (
    <Button onClick={() => setStarting(true)}>
      <CalendarPlus aria-hidden="true" />
      Start fiscal year
    </Button>
  ) : null;

  return (
    <Page
      crumbs={
        <>
          <Crumb>
            <Link to="/invoices">Invoices</Link>
          </Crumb>
          <Crumb current>Fiscal years</Crumb>
        </>
      }
    >
      <PageHeader title="Fiscal years" description={EXPLANATION} actions={startButton} />
      {years.isPending ? (
        <ListSkeleton rows={3} label="Loading fiscal years" />
      ) : years.isError ? (
        <ErrorState error={years.error} onRetry={() => void years.refetch()} />
      ) : rows.length === 0 ? (
        <NoRecordsState
          title="No fiscal year started"
          description="Issuing an invoice is refused until a fiscal year is started."
          action={startButton}
        />
      ) : (
        <ul className="bg-card shadow-raised divide-y rounded-lg">
          {rows.map((row) => (
            <li key={row.label} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <p className="tabular min-w-20 text-sm font-medium">{row.label}</p>
              {row.current ? (
                <Badge tone="success" dot>
                  Current
                </Badge>
              ) : (
                <Badge tone="neutral">Closed</Badge>
              )}
              <div className="text-muted-foreground tabular grid w-full gap-0.5 text-[13px] sm:ml-auto sm:w-auto sm:text-right">
                <p>{`Next invoice ${nextNumber('invoice', row.label, row.nextInvoice)}`}</p>
                <p>{`Next credit note ${nextNumber('credit_note', row.label, row.nextCreditNote)}`}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {starting ? (
        <StartDialog suggestedLabel={nextYearAfter(rows)} onClose={() => setStarting(false)} />
      ) : null}
    </Page>
  );
}
