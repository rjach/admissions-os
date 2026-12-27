import { daysFromTo, MAX_REPORT_PERIOD_DAYS, type ReportContent } from '@aos/shared';
import {
  FIELD_EXAMPLES,
  addDays,
  Button,
  DatePicker,
  DescriptionList,
  Field,
  FormMessage,
  formatIsoDate,
  Input,
  ListLoading,
  SegmentedControl,
  Section,
  Select,
  todayIso,
  toast,
} from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Save, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { ErrorState, NoRecordsState, NoResultsState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { createReport, exportFeeLedger, type CreateReportBody } from '@/lib/compliance-actions';
import {
  complianceKeys,
  reportPreviewQueryOptions,
  type ReportKind,
  type ReportPeriod,
} from '@/lib/compliance-api';
import { complianceFailureMessage, PERIOD_INVALID } from '@/lib/compliance-errors';
import { REPORT_KIND_LABELS } from '@/lib/compliance-labels';
import { formatMoney, parseMoneyToMinor } from '@/lib/money';
import { deliverCsv } from './csv-export';

/** Rows shown on screen per table; the saved report and its CSV hold them all. */
const PREVIEW_ROW_LIMIT = 100;
const MAX_INCOME_LINES = 10;
/** Currencies an institution usually pays commission in. NPR first: the report is to a Nepali ministry. */
const INCOME_CURRENCIES = ['NPR', 'AUD', 'USD', 'GBP', 'CAD', 'NZD', 'EUR'] as const;
type IncomeCurrency = (typeof INCOME_CURRENCIES)[number];

const KIND_OPTIONS = [
  { value: 'quarterly', label: REPORT_KIND_LABELS.quarterly },
  { value: 'annual', label: REPORT_KIND_LABELS.annual },
] as const satisfies readonly { value: ReportKind; label: string }[];

interface IncomeDraft {
  key: number;
  currency: IncomeCurrency | '';
  receivedText: string;
  outstandingText: string;
}

/**
 * Whether a period can be sent: both dates chosen, the end on or after the
 * start, and a year at most. The same rule as the API.
 */
export function periodIsComplete(start: string, end: string): boolean {
  if (!start || !end) return false;
  const days = daysFromTo(start, end);
  return days >= 0 && days < MAX_REPORT_PERIOD_DAYS;
}

/**
 * The income lines as the API takes them, or the first problem with them.
 *
 * @returns The lines, or a whole sentence saying what to fix
 */
export function incomeLinesOf(
  drafts: readonly IncomeDraft[],
): { ok: true; lines: CreateReportBody['income'] } | { ok: false; problem: string } {
  const lines: CreateReportBody['income'] = [];
  for (const draft of drafts) {
    if (!draft.currency) return { ok: false, problem: 'Choose the currency of each income line.' };
    const received = parseMoneyToMinor(draft.receivedText || '0');
    const outstanding = parseMoneyToMinor(draft.outstandingText || '0');
    if (!received.ok || !outstanding.ok) {
      return { ok: false, problem: 'Write each amount as a number, such as 1500.50.' };
    }
    lines.push({
      currency: draft.currency,
      receivedMinor: received.minor,
      outstandingMinor: outstanding.minor,
    });
  }
  if (new Set(lines.map((line) => line.currency)).size !== lines.length) {
    return { ok: false, problem: 'Use one income line per currency.' };
  }
  return { ok: true, lines };
}

/**
 * Builds the quarterly or annual report for a period the owner chooses,
 * shows what it would hold, and saves a frozen copy. Also exports the fee
 * ledger for the same period.
 */
export function ReportBuilder() {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<ReportKind>('quarterly');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [income, setIncome] = useState<IncomeDraft[]>([]);
  const [incomeProblem, setIncomeProblem] = useState<string>();
  const nextKey = useRef(0);
  const complete = periodIsComplete(periodStart, periodEnd);
  const period: ReportPeriod = { kind, periodStart, periodEnd };

  const save = useMutation({
    mutationFn: createReport,
    onSuccess: async () => {
      toast.success('Report saved');
      await queryClient.invalidateQueries({ queryKey: complianceKeys.reports() });
    },
  });
  const ledger = useMutation({
    mutationFn: exportFeeLedger,
    onSuccess: (file) => deliverCsv(file, 'Fee ledger downloaded'),
  });

  function addIncomeLine() {
    if (income.length >= MAX_INCOME_LINES) return;
    const key = nextKey.current++;
    setIncome((previous) => [
      ...previous,
      { key, currency: '', receivedText: '', outstandingText: '' },
    ]);
  }

  function changeIncome(key: number, next: Partial<IncomeDraft>) {
    setIncome((previous) =>
      previous.map((line) => (line.key === key ? { ...line, ...next } : line)),
    );
  }

  function saveReport() {
    const parsed = incomeLinesOf(income);
    setIncomeProblem(parsed.ok ? undefined : parsed.problem);
    if (!parsed.ok || !complete) return;
    save.mutate({ ...period, income: parsed.lines });
  }

  const periodWrong = Boolean(periodStart && periodEnd) && !complete;
  return (
    <div className="grid gap-8">
      <Section
        title="Period"
        description="Nepali fiscal quarters are not worked out here. Choose the AD start and end dates of the ministry’s quarter or year you are reporting on."
      >
        <div className="grid gap-4 p-4">
          <Field label="Report">
            <SegmentedControl value={kind} onChange={setKind} options={KIND_OPTIONS} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From (AD)">
              <DatePicker
                value={periodStart}
                onChange={setPeriodStart}
                max={periodEnd || todayIso()}
              />
            </Field>
            <Field label="To (AD)" error={periodWrong ? PERIOD_INVALID : undefined}>
              <DatePicker
                value={periodEnd}
                onChange={setPeriodEnd}
                {...(periodStart
                  ? { min: periodStart, max: addDays(periodStart, MAX_REPORT_PERIOD_DAYS - 1) }
                  : {})}
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!complete}
              pending={ledger.isPending}
              onClick={() => ledger.mutate({ periodStart, periodEnd })}
            >
              <Download aria-hidden="true" />
              {ledger.isPending ? 'Preparing the ledger' : 'Export fee ledger (CSV)'}
            </Button>
          </div>
          {ledger.isError ? (
            <FormMessage>
              {complianceFailureMessage(
                ledger.error,
                'Could not export the fee ledger. Try again.',
              )}
            </FormMessage>
          ) : null}
        </div>
      </Section>
      {complete ? (
        <Preview
          period={period}
          income={income}
          incomeProblem={incomeProblem}
          onAddIncome={addIncomeLine}
          onChangeIncome={changeIncome}
          onRemoveIncome={(key) =>
            setIncome((previous) => previous.filter((line) => line.key !== key))
          }
          saving={save.isPending}
          saveFailure={
            save.isError
              ? complianceFailureMessage(save.error, 'Could not save the report. Try again.')
              : null
          }
          onSave={saveReport}
        />
      ) : (
        <NoRecordsState
          title="Choose a period to see the report"
          description="Students sent abroad are those whose visa was granted in the period. Fees paid to foreign institutions are the remittances recorded in the period."
        />
      )}
    </div>
  );
}

function Preview({
  period,
  income,
  incomeProblem,
  onAddIncome,
  onChangeIncome,
  onRemoveIncome,
  saving,
  saveFailure,
  onSave,
}: {
  period: ReportPeriod;
  income: IncomeDraft[];
  incomeProblem: string | undefined;
  onAddIncome: () => void;
  onChangeIncome: (key: number, next: Partial<IncomeDraft>) => void;
  onRemoveIncome: (key: number) => void;
  saving: boolean;
  saveFailure: string | null;
  onSave: () => void;
}) {
  const preview = useQuery(reportPreviewQueryOptions(period));
  if (preview.isPending) return <ListLoading rows={5} label="Loading the preview" />;
  if (preview.isError) {
    if (preview.error instanceof ApiError && preview.error.code === 'conflict') {
      return (
        <NoResultsState
          title="This period is too large for one report"
          description={complianceFailureMessage(preview.error, PERIOD_INVALID)}
        />
      );
    }
    return <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />;
  }
  const { content } = preview.data;
  return (
    <div className="grid gap-8">
      <StudentsSent content={content} />
      <Remittances content={content} />
      <Section
        title="Income from foreign institutions"
        description="Type what the institutions paid you in the period and what is still owed. Commissions are not tracked here yet."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={onAddIncome}
            disabled={income.length >= MAX_INCOME_LINES}
          >
            <Plus aria-hidden="true" />
            Add a currency
          </Button>
        }
      >
        {income.length === 0 ? (
          <p className="text-muted-foreground px-4 py-3 text-[13px]">
            No income typed. Add a line per currency if you received any.
          </p>
        ) : (
          <ul aria-label="Income lines" className="divide-y">
            {income.map((line, index) => (
              <IncomeRow
                key={line.key}
                line={line}
                number={index + 1}
                onChange={(next) => onChangeIncome(line.key, next)}
                onRemove={() => onRemoveIncome(line.key)}
              />
            ))}
          </ul>
        )}
      </Section>
      {incomeProblem ? <FormMessage>{incomeProblem}</FormMessage> : null}
      {saveFailure ? <FormMessage>{saveFailure}</FormMessage> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={onSave} pending={saving}>
          <Save aria-hidden="true" />
          {saving ? 'Saving the report' : 'Save report'}
        </Button>
        <span className="text-muted-foreground text-[13px]">
          A saved report keeps these figures even if records change later.
        </span>
      </div>
    </div>
  );
}

function IncomeRow({
  line,
  number,
  onChange,
  onRemove,
}: {
  line: IncomeDraft;
  number: number;
  onChange: (next: Partial<IncomeDraft>) => void;
  onRemove: () => void;
}) {
  return (
    <li className="grid gap-3 px-4 py-3 sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
      <Field label={`Currency, line ${String(number)}`}>
        <Select<IncomeCurrency>
          value={line.currency}
          onChange={(currency) => onChange({ currency })}
          options={INCOME_CURRENCIES.map((code) => ({ value: code, label: code }))}
          placeholder="Choose"
        />
      </Field>
      <Field label={`Received, line ${String(number)}`}>
        <Input
          placeholder={FIELD_EXAMPLES.amount}
          inputMode="decimal"
          autoComplete="off"
          className="tabular"
          value={line.receivedText}
          onChange={(event) => onChange({ receivedText: event.target.value })}
        />
      </Field>
      <Field label={`Still owed, line ${String(number)}`}>
        <Input
          placeholder={FIELD_EXAMPLES.amount}
          inputMode="decimal"
          autoComplete="off"
          className="tabular"
          value={line.outstandingText}
          onChange={(event) => onChange({ outstandingText: event.target.value })}
        />
      </Field>
      <Button
        variant="quiet"
        size="icon"
        aria-label={`Remove income line ${String(number)}`}
        onClick={onRemove}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </li>
  );
}

function StudentsSent({ content }: { content: ReportContent }) {
  const rows = content.studentsSent;
  return (
    <Section
      title={`Students sent abroad: ${String(rows.length)}`}
      description="Students whose visa was granted in the period, with the institution and course from their application."
    >
      {rows.length === 0 ? (
        <NoRecordsState
          title="No visas granted in this period"
          description="A student appears here once their visa grant is recorded on their visa case."
        />
      ) : (
        <ul aria-label="Students sent abroad" className="divide-y">
          {rows.slice(0, PREVIEW_ROW_LIMIT).map((row, index) => (
            <li key={index} className="grid gap-0.5 px-4 py-2.5">
              <span className="text-[13px] font-medium">{row.studentName}</span>
              <span className="text-muted-foreground text-xs break-words">
                {[row.institution, row.course, row.level, row.destinationCountry]
                  .filter(Boolean)
                  .join(', ')}
              </span>
              <span className="text-muted-foreground tabular text-xs">
                {`Visa granted ${formatIsoDate(row.grantedOn)}`}
              </span>
            </li>
          ))}
          {rows.length > PREVIEW_ROW_LIMIT ? (
            <li className="text-muted-foreground px-4 py-2.5 text-[13px]">
              {`${String(rows.length - PREVIEW_ROW_LIMIT)} more are in the saved report and its CSV.`}
            </li>
          ) : null}
        </ul>
      )}
    </Section>
  );
}

function Remittances({ content }: { content: ReportContent }) {
  const rows = content.remittances;
  return (
    <Section
      title="Fees paid to foreign institutions"
      description="Remittances recorded in the period, by the date the bank sent them."
    >
      {rows.length === 0 ? (
        <NoRecordsState
          title="No remittances in this period"
          description="Remittances are recorded on each application once its NOC is issued."
        />
      ) : (
        <div className="grid">
          <DescriptionList
            items={content.remittanceTotals.map((total) => ({
              label: `Total in ${total.currency}`,
              value: formatMoney(total.amountMinor, total.currency),
            }))}
          />
          <ul aria-label="Remittances" className="divide-y border-t">
            {rows.slice(0, PREVIEW_ROW_LIMIT).map((row, index) => (
              <li key={index} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5">
                <span className="min-w-0 flex-1 basis-40 text-[13px]">{row.institution}</span>
                <span className="text-muted-foreground text-xs">{row.bank}</span>
                <span className="text-muted-foreground tabular text-xs">
                  {formatIsoDate(row.paidOn)}
                </span>
                <span className="tabular text-[13px]">
                  {formatMoney(row.amountMinor, row.currency)}
                </span>
              </li>
            ))}
            {rows.length > PREVIEW_ROW_LIMIT ? (
              <li className="text-muted-foreground px-4 py-2.5 text-[13px]">
                {`${String(rows.length - PREVIEW_ROW_LIMIT)} more are in the saved report and its CSV.`}
              </li>
            ) : null}
          </ul>
        </div>
      )}
    </Section>
  );
}
