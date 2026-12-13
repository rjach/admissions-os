import {
  invoiceTotals,
  lineVatMinor,
  type FeeScheduleItem,
  type IssueInvoiceBody,
  type VatTerms,
} from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Badge,
  Button,
  Combobox,
  DescriptionList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  Input,
  ListLoading,
  Textarea,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { PencilLine, Trash2 } from 'lucide-react';
import { useRef, useState, type SubmitEvent } from 'react';
import { ErrorState, NoRecordsState } from '@/components/states';
import { issueInvoice } from '@/lib/fees-actions';
import { schedulePickerQueryOptions, vatTermsQueryOptions } from '@/lib/fees-api';
import { feeFailureMessage } from '@/lib/fees-errors';
import { FEE_CURRENCY_CODE, formatBasisPoints } from '@/lib/fees-labels';
import { formatMoney, minorToDecimalText, parseMoneyToMinor } from '@/lib/money';
import { FeeStudentPicker } from './fee-student-picker';
import { useFeeRefresh } from './use-fee-refresh';

const MAX_LINES = 20;
const REASON_MAX_LENGTH = 1000;

interface LineDraft {
  key: number;
  item: FeeScheduleItem;
  /** Shown only to a person with `fee.override`. */
  overriding: boolean;
  amountText: string;
  reason: string;
}

interface LineErrors {
  amount?: string;
  reason?: string;
}

interface DialogErrors {
  student?: string;
  lines?: string;
  byLine: Record<number, LineErrors>;
}

/** The line's amount: the schedule's, or the changed one when it reads and differs. */
function amountOf(line: LineDraft): number {
  if (!line.overriding) return line.item.amountMinor;
  const parsed = parseMoneyToMinor(line.amountText);
  return parsed.ok ? parsed.minor : line.item.amountMinor;
}

function isChanged(line: LineDraft): boolean {
  return line.overriding && amountOf(line) !== line.item.amountMinor;
}

function lineErrorsOf(line: LineDraft): LineErrors {
  if (!line.overriding) return {};
  const errors: LineErrors = {};
  if (!parseMoneyToMinor(line.amountText).ok) errors.amount = 'Write the amount, such as 25000.';
  const reason = line.reason.trim();
  if (isChanged(line) && !reason) errors.reason = 'Say why this fee differs from the schedule.';
  else if (reason.length > REASON_MAX_LENGTH) errors.reason = 'Keep the reason to a paragraph.';
  return errors;
}

function bodyOf(studentId: string, lines: readonly LineDraft[]): IssueInvoiceBody {
  return {
    studentId,
    lines: lines.map((line) =>
      isChanged(line)
        ? {
            scheduleItemId: line.item.id,
            amountMinor: amountOf(line),
            overrideReason: line.reason.trim(),
          }
        : { scheduleItemId: line.item.id },
    ),
  };
}

/**
 * Issues an invoice from the fee schedule (Release 1 plan, area 6: same fee
 * for the same service). A person with `fee.override` may change an amount,
 * and must say why; the reason is stored on the line and audited.
 */
export function IssueInvoiceDialog({
  student,
  canOverride,
  canSetVatNumber,
  onClose,
}: {
  /** Set when the dialog opens from one student's fees. */
  student?: { id: string; fullName: string };
  canOverride: boolean;
  /** The owner may set the VAT number, so the note links to the settings. */
  canSetVatNumber: boolean;
  onClose: () => void;
}) {
  const refresh = useFeeRefresh();
  const schedule = useQuery(schedulePickerQueryOptions);
  const vatTerms = useQuery(vatTermsQueryOptions);
  const [chosen, setChosen] = useState(student ?? null);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [errors, setErrors] = useLiveErrors<DialogErrors>({ byLine: {} }, errorsNow, [
    chosen,
    lines,
  ]);
  const nextKey = useRef(0);
  const issue = useMutation({
    mutationFn: issueInvoice,
    onSuccess: async (result, body) => {
      toast.success(`Invoice ${result.number} issued`);
      await refresh({ studentId: body.studentId });
      onClose();
    },
  });

  function addLine(itemId: string | null) {
    const item = schedule.data?.items.find((candidate) => candidate.id === itemId);
    if (!item || lines.length >= MAX_LINES) return;
    const key = nextKey.current++;
    setLines((previous) => [
      ...previous,
      {
        key,
        item,
        overriding: false,
        amountText: minorToDecimalText(item.amountMinor),
        reason: '',
      },
    ]);
  }

  function changeLine(key: number, next: Partial<LineDraft>) {
    setLines((previous) =>
      previous.map((line) => (line.key === key ? { ...line, ...next } : line)),
    );
  }

  /** The form's checks on what is on screen now. */
  function errorsNow(): DialogErrors {
    const next: DialogErrors = { byLine: {} };
    if (!chosen) next.student = 'Choose the student.';
    if (lines.length === 0) next.lines = 'Add at least one fee from the schedule.';
    for (const line of lines) {
      const lineErrors = lineErrorsOf(line);
      if (Object.keys(lineErrors).length > 0) next.byLine[line.key] = lineErrors;
    }
    return next;
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    const invalid =
      next.student !== undefined || next.lines !== undefined || Object.keys(next.byLine).length > 0;
    if (invalid || !chosen) return;
    issue.mutate(bodyOf(chosen.id, lines));
  }

  const hasSchedule = (schedule.data?.items.length ?? 0) > 0;
  const blockedByVat = vatBlocks(vatTerms.data, lines);

  return (
    <Dialog open onOpenChange={(open) => !open && !issue.isPending && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Issue an invoice</DialogTitle>
            <DialogDescription>
              Fees come from your fee schedule, so every student pays the same for the same service.
              The invoice number is given when you issue it.
            </DialogDescription>
          </DialogHeader>
          {schedule.isPending ? (
            <ListLoading rows={2} label="Loading the fee schedule" />
          ) : schedule.isError ? (
            <ErrorState error={schedule.error} onRetry={() => void schedule.refetch()} />
          ) : !hasSchedule ? (
            <NoRecordsState
              title="No fees in the schedule yet"
              description="An invoice is made from the fee schedule. The owner or finance adds fees under Fees, Schedule."
            />
          ) : (
            <div className="grid gap-4">
              <Field label="Student" error={errors.student}>
                {student ? (
                  <Input value={student.fullName} readOnly disabled />
                ) : (
                  <FeeStudentPicker
                    value={chosen?.id ?? null}
                    selectedLabel={chosen?.fullName ?? null}
                    onChange={setChosen}
                  />
                )}
              </Field>
              <Field
                label="Add a fee"
                hint="Choose each fee from the schedule."
                error={errors.lines}
              >
                <Combobox
                  value={null}
                  onChange={addLine}
                  options={schedule.data.items.map((item) => ({
                    value: item.id,
                    label: item.name,
                    description: `${formatMoney(item.amountMinor, FEE_CURRENCY_CODE)}${item.vatApplies ? ', VAT applies' : ''}`,
                  }))}
                  placeholder="Choose a fee"
                  searchPlaceholder="Search the schedule"
                  emptyText="No fee matches"
                  disabled={lines.length >= MAX_LINES}
                />
              </Field>
              {lines.length > 0 ? (
                <ul
                  aria-label="Invoice lines"
                  className="bg-card shadow-raised divide-y rounded-lg"
                >
                  {lines.map((line) => (
                    <InvoiceLineRow
                      key={line.key}
                      line={line}
                      errors={errors.byLine[line.key] ?? {}}
                      canOverride={canOverride}
                      rateBasisPoints={vatTerms.data?.rateBasisPoints ?? null}
                      onChange={(next) => changeLine(line.key, next)}
                      onRemove={() =>
                        setLines((previous) => previous.filter((other) => other.key !== line.key))
                      }
                    />
                  ))}
                </ul>
              ) : null}
              <InvoicePreview
                lines={lines}
                terms={vatTerms.data}
                termsFailed={vatTerms.isError}
                canSetVatNumber={canSetVatNumber}
              />
            </div>
          )}
          {issue.isError ? (
            <FormMessage>
              {feeFailureMessage(issue.error, 'Could not issue the invoice. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={issue.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={issue.isPending} disabled={!hasSchedule || blockedByVat}>
              {issue.isPending ? 'Issuing' : 'Issue invoice'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function InvoiceLineRow({
  line,
  errors,
  canOverride,
  rateBasisPoints,
  onChange,
  onRemove,
}: {
  line: LineDraft;
  errors: LineErrors;
  canOverride: boolean;
  rateBasisPoints: number | null;
  onChange: (next: Partial<LineDraft>) => void;
  onRemove: () => void;
}) {
  const vat = lineVat(line, rateBasisPoints);
  return (
    <li className="grid gap-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 text-[13px] font-medium">{line.item.name}</span>
        {line.item.vatApplies ? <Badge tone="neutral">VAT applies</Badge> : null}
        <span className="tabular grid text-right text-[13px]">
          <span>{formatMoney(amountOf(line), FEE_CURRENCY_CODE)}</span>
          {vat > 0 ? (
            <span className="text-muted-foreground text-xs">
              {`VAT ${formatMoney(vat, FEE_CURRENCY_CODE)}`}
            </span>
          ) : null}
        </span>
        <div className="flex gap-1">
          {canOverride && !line.overriding ? (
            <Button
              variant="quiet"
              size="sm"
              onClick={() => onChange({ overriding: true })}
              aria-label={`Change the amount of ${line.item.name}`}
            >
              <PencilLine aria-hidden="true" />
              Change amount
            </Button>
          ) : null}
          <Button
            variant="quiet"
            size="icon"
            onClick={onRemove}
            aria-label={`Remove ${line.item.name}`}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </div>
      {line.overriding ? (
        <div className="grid gap-3">
          <Field
            label={`Amount for ${line.item.name} (NPR)`}
            hint={`The schedule says ${formatMoney(line.item.amountMinor, FEE_CURRENCY_CODE)}.`}
            error={errors.amount}
          >
            <Input
              placeholder={FIELD_EXAMPLES.amount}
              inputMode="decimal"
              autoComplete="off"
              className="tabular"
              value={line.amountText}
              onChange={(event) => onChange({ amountText: event.target.value })}
            />
          </Field>
          <Field
            label={`Why ${line.item.name} differs from the schedule`}
            hint="Kept on the invoice line and in the audit log."
            error={errors.reason}
          >
            <Textarea
              placeholder="For example: discount agreed with the family"
              value={line.reason}
              onChange={(event) => onChange({ reason: event.target.value })}
            />
          </Field>
        </div>
      ) : null}
    </li>
  );
}

/**
 * A line's VAT, worked out as the API does (`lineVatMinor`, half up per line):
 * only on a fee that charges VAT and only when the organisation has a VAT
 * number and the pack a settled rate (`rateBasisPoints` is null otherwise).
 */
function lineVat(line: LineDraft, rateBasisPoints: number | null): number {
  if (!line.item.vatApplies || rateBasisPoints === null) return 0;
  return lineVatMinor(amountOf(line), rateBasisPoints);
}

/** The pack has no settled rate and a chosen fee charges VAT: the API would refuse. */
function vatBlocks(terms: VatTerms | undefined, lines: readonly LineDraft[]): boolean {
  return (
    terms?.unavailableReason === 'rate_unavailable' && lines.some((line) => line.item.vatApplies)
  );
}

/** The amounts before issuing, worked out with the same functions as the API. */
function InvoicePreview({
  lines,
  terms,
  termsFailed,
  canSetVatNumber,
}: {
  lines: readonly LineDraft[];
  terms: VatTerms | undefined;
  termsFailed: boolean;
  canSetVatNumber: boolean;
}) {
  const rate = terms?.rateBasisPoints ?? null;
  const totals = invoiceTotals(
    lines.map((line) => ({ amountMinor: amountOf(line), vatMinor: lineVat(line, rate) })),
  );
  const vatLabel = rate === null ? 'VAT' : `VAT at ${formatBasisPoints(rate)}`;
  return (
    <div className="grid gap-3">
      <div className="bg-muted rounded-md px-4 py-3">
        <DescriptionList
          items={[
            { label: 'Fees', value: formatMoney(totals.subtotalMinor, FEE_CURRENCY_CODE) },
            { label: vatLabel, value: formatMoney(totals.vatMinor, FEE_CURRENCY_CODE) },
            { label: 'Total', value: formatMoney(totals.totalMinor, FEE_CURRENCY_CODE) },
          ]}
        />
      </div>
      <VatNote
        terms={terms}
        termsFailed={termsFailed}
        blocked={vatBlocks(terms, lines)}
        canSetVatNumber={canSetVatNumber}
      />
    </div>
  );
}

function VatNote({
  terms,
  termsFailed,
  blocked,
  canSetVatNumber,
}: {
  terms: VatTerms | undefined;
  termsFailed: boolean;
  blocked: boolean;
  canSetVatNumber: boolean;
}) {
  if (termsFailed) {
    return (
      <p className="text-muted-foreground text-[13px]">
        Could not check VAT just now. The invoice shows its VAT once issued.
      </p>
    );
  }
  if (!terms) return <p className="text-muted-foreground text-[13px]">Checking VAT</p>;
  if (terms.unavailableReason === 'no_vat_number') {
    return (
      <p className="text-muted-foreground text-[13px]">
        No VAT is added: your organisation has no VAT number.{' '}
        {canSetVatNumber ? (
          <Link to="/settings/organisation" className="text-primary-ink hover:underline">
            Set the VAT number
          </Link>
        ) : null}
      </p>
    );
  }
  if (terms.unavailableReason === 'rate_unavailable') {
    const sentence =
      'This invoice cannot carry VAT until the VAT rate is confirmed in the Nepal country pack.';
    return blocked ? (
      <FormMessage>{`${sentence} Remove the fees that charge VAT to issue it now.`}</FormMessage>
    ) : (
      <p className="text-muted-foreground text-[13px]">{sentence}</p>
    );
  }
  return (
    <p className="text-muted-foreground text-xs">
      {`VAT rate from the ${terms.packCode} country pack, version ${terms.packVersion}.`}
    </p>
  );
}
