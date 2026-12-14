import {
  can,
  FUNDS_CURRENCIES,
  MAX_FUNDS_EVIDENCE_LINES,
  VISA_PREPARATION_STAGES,
  type FundsCurrency,
  type FundsFigure,
  type FundsResult,
  type FundsWorksheet,
  type Role,
  type VisaCase,
  type VisaStage,
} from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Badge,
  Button,
  Combobox,
  DatePicker,
  Field,
  FormMessage,
  formatIsoDate,
  Input,
  Section,
  SegmentedControl,
  todayIso,
  toast,
  type ComboboxOption,
  type DatePreset,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, EyeOff, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { ErrorState, NoAccessState } from '@/components/states';
import { documentTypeName } from '@/lib/document-type-names';
import { checklistQueryOptions } from '@/lib/documents-api';
import { formatDateTime } from '@/lib/format';
import { formatMoney, formatRate } from '@/lib/money';
import { readFundsWorksheet, saveFundsWorksheet } from '@/lib/visa-actions';
import { visaKeys } from '@/lib/visa-api';
import { fundsFailureMessage } from '@/lib/visa-errors';
import { confidenceLabel, FUNDS_COMPONENT_LABELS } from '@/lib/visa-labels';
import {
  bodyOf,
  draftErrors,
  draftOf,
  liveCalculation,
  type EvidenceDraft,
  type FundsDraft,
  type FundsDraftErrors,
} from './funds-draft';

const AUD = 'AUD';
const RATE_PRESETS: readonly DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Yesterday', days: -1 },
];
const REVIEW_NOTE =
  'This worksheet assists a person’s review. It compares amounts a person entered; it does not verify the documents and says nothing about the visa decision.';

/** Stages at which the API accepts a new worksheet: preparation, and while further information is requested. */
function worksheetCanChange(stage: VisaStage): boolean {
  return (
    VISA_PREPARATION_STAGES.some((preparation) => preparation === stage) ||
    stage === 'further_information_requested'
  );
}

/**
 * The funds worksheet of a visa case (`docs/03-workflows.md`, step 8). The
 * amounts are sensitive and every read is audited, so nothing loads until the
 * person asks. Loaded on first use, so the case page's chunk stays small.
 */
export default function FundsWorksheetPanel({
  visaCase,
  role,
}: {
  visaCase: VisaCase;
  role: Role;
}) {
  const read = useMutation({ mutationFn: () => readFundsWorksheet(visaCase.id) });

  if (!can(role, 'funds_worksheet.read')) {
    return (
      <Section title="Funds worksheet" card={false}>
        <NoAccessState />
      </Section>
    );
  }
  if (read.isError) {
    return (
      <Section title="Funds worksheet" card={false}>
        <ErrorState error={read.error} onRetry={() => read.mutate()} />
      </Section>
    );
  }
  if (!read.data) {
    return (
      <Section
        title="Funds worksheet"
        description="What the student must show for the first year, from the country pack figures and the amounts staff enter, compared with the evidence on file."
      >
        <div className="grid justify-items-start gap-3">
          <p className="text-muted-foreground text-[13px]">
            The amounts are sensitive, so they are shown only when you ask. Each time they are shown
            is recorded in the audit log.
          </p>
          <Button variant="secondary" pending={read.isPending} onClick={() => read.mutate()}>
            <Calculator aria-hidden="true" />
            {read.isPending ? 'Opening' : 'Show funds worksheet'}
          </Button>
        </div>
      </Section>
    );
  }
  return (
    <Section
      title="Funds worksheet"
      description="What the student must show for the first year, compared with the evidence on file."
      actions={
        <Button variant="quiet" size="sm" onClick={read.reset}>
          <EyeOff aria-hidden="true" />
          Hide worksheet
        </Button>
      }
    >
      <WorksheetForm
        visaCase={visaCase}
        worksheet={read.data}
        roleCanWrite={can(role, 'funds_worksheet.write')}
        stageAllowsChange={worksheetCanChange(visaCase.stage)}
      />
    </Section>
  );
}

function WorksheetForm({
  visaCase,
  worksheet,
  roleCanWrite,
  stageAllowsChange,
}: {
  visaCase: VisaCase;
  worksheet: FundsWorksheet;
  roleCanWrite: boolean;
  stageAllowsChange: boolean;
}) {
  const canWrite = roleCanWrite && stageAllowsChange;
  const queryClient = useQueryClient();
  const today = todayIso();
  const [draft, setDraft] = useState<FundsDraft>(() => draftOf(worksheet.saved));
  const [errors, setErrors] = useLiveErrors<FundsDraftErrors>({}, errorsNow, [draft]);
  const [savedNow, setSavedNow] = useState(false);
  const nextKey = useRef(draft.evidence.length);
  const { figures } = worksheet.current;
  const calculation = liveCalculation(figures, draft);
  const save = useMutation({
    mutationFn: () => {
      const body = bodyOf(draft);
      if (!body) throw new Error('The worksheet draft did not pass its schema after its checks');
      return saveFundsWorksheet(visaCase.id, body);
    },
    onSuccess: async () => {
      toast.success('Funds worksheet saved');
      setSavedNow(true);
      // The lodge gates read the saved worksheet.
      await queryClient.invalidateQueries({ queryKey: visaKeys.detail(visaCase.id) });
    },
  });
  const change = (next: Partial<FundsDraft>) => setDraft((previous) => ({ ...previous, ...next }));
  const changeLine = (key: number, next: Partial<EvidenceDraft>) =>
    change({
      evidence: draft.evidence.map((line) => (line.key === key ? { ...line, ...next } : line)),
    });

  /** The form's checks on what is on screen now. */
  function errorsNow(): FundsDraftErrors {
    return draftErrors(draft, today);
  }

  function submit() {
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    if (!bodyOf(draft)) {
      setErrors({ evidence: 'Check the amounts: one is larger than a worksheet can hold.' });
      return;
    }
    save.mutate();
  }

  function addLine() {
    const key = nextKey.current;
    nextKey.current += 1;
    change({
      evidence: [...draft.evidence, { key, documentId: null, amount: '', currency: 'NPR' }],
    });
  }

  return (
    <div className="grid gap-8">
      <PackNotice worksheet={worksheet} today={today} />
      <Required
        figures={figures}
        worksheet={worksheet}
        draft={draft}
        errors={errors}
        result={calculation?.ok ? calculation.result : null}
        readOnly={!canWrite}
        onChange={change}
      />
      <div className="grid gap-3">
        <h3 className="text-sm font-medium">Evidence on file</h3>
        <p className="text-muted-foreground text-[13px]">
          One line per approved document, with the total it shows. NPR lines are added up and
          converted once with the rate below, rounding down.
        </p>
        <EvidenceLines
          studentId={visaCase.student.id}
          lines={draft.evidence}
          errors={errors.lines ?? {}}
          readOnly={!canWrite}
          onChangeLine={changeLine}
          onRemove={(key) =>
            change({ evidence: draft.evidence.filter((line) => line.key !== key) })
          }
        />
        {canWrite && draft.evidence.length < MAX_FUNDS_EVIDENCE_LINES ? (
          <Button variant="secondary" size="sm" className="justify-self-start" onClick={addLine}>
            <Plus aria-hidden="true" />
            Add an evidence line
          </Button>
        ) : null}
        {errors.evidence ? <FormMessage>{errors.evidence}</FormMessage> : null}
      </div>
      <RateFields
        draft={draft}
        errors={errors}
        readOnly={!canWrite}
        today={today}
        onChange={change}
      />
      <Totals calculation={calculation} />
      <p role="note" className="text-muted-foreground text-[13px]">
        {REVIEW_NOTE}
      </p>
      <SavedLine
        worksheet={worksheet}
        savedNow={savedNow}
        roleCanWrite={roleCanWrite}
        stageAllowsChange={stageAllowsChange}
      />
      {save.isError ? <FormMessage>{fundsFailureMessage(save.error)}</FormMessage> : null}
      {canWrite ? (
        <Button className="justify-self-start" pending={save.isPending} onClick={submit}>
          {save.isPending ? 'Saving worksheet' : 'Save worksheet'}
        </Button>
      ) : null}
    </div>
  );
}

function PackNotice({ worksheet, today }: { worksheet: FundsWorksheet; today: string }) {
  const { pack } = worksheet.current;
  const savedVersion = worksheet.saved?.pack.version;
  return (
    <div className="grid gap-2">
      <p className="text-muted-foreground text-[13px]">
        {`Living costs from the ${pack.code} pack, version ${pack.version}. Next review ${formatIsoDate(pack.nextReview)}.`}
      </p>
      {pack.nextReview < today ? (
        <Warning>
          The pack is past its review date. The figures may have changed; check them on the official
          site before relying on this worksheet.
        </Warning>
      ) : null}
      {savedVersion && savedVersion !== pack.version ? (
        <Warning>
          {`The saved worksheet used pack version ${savedVersion}. Saving it again uses version ${pack.version}.`}
        </Warning>
      ) : null}
    </div>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <div className="bg-warning/10 flex items-start gap-2.5 rounded-md px-3 py-2.5 text-[13px] leading-snug">
      <TriangleAlert aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

/** Where a pack figure came from, as the pack states it. */
function FigureSource({ figure }: { figure: FundsFigure }) {
  return (
    <span className="text-faint-foreground grid gap-0.5 text-xs">
      <span>
        {`${formatMoney(figure.amountMinor, figure.currency)} a year. Sources ${figure.sourceIds.join(', ')}, retrieved ${formatIsoDate(figure.retrievedOn)}. ${confidenceLabel(figure.confidence)}.`}
      </span>
      {figure.noteEn ? <span>{figure.noteEn}</span> : null}
      {figure.noteEn?.includes('official site') ? null : (
        <span>Check the official site for the current figure.</span>
      )}
    </span>
  );
}

function amountOf(result: FundsResult | null, component: string): string {
  const line = result?.required.components.find((entry) => entry.component === component);
  return line ? formatMoney(line.amountMinor, AUD) : '';
}

function Required({
  figures,
  worksheet,
  draft,
  errors,
  result,
  readOnly,
  onChange,
}: {
  figures: readonly FundsFigure[];
  worksheet: FundsWorksheet;
  draft: FundsDraft;
  errors: FundsDraftErrors;
  result: FundsResult | null;
  readOnly: boolean;
  onChange: (next: Partial<FundsDraft>) => void;
}) {
  const figure = (key: FundsFigure['key']) => figures.find((entry) => entry.key === key);
  const student = figure('student');
  const partner = figure('partner');
  const child = figure('child');
  const { familyRule } = worksheet.current;
  return (
    <div className="grid gap-3">
      <h3 className="text-sm font-medium">Required for the first year</h3>
      <ul className="bg-background divide-y rounded-md border" aria-label="Required amounts">
        <RequiredRow
          label={FUNDS_COMPONENT_LABELS.living_student}
          amount={amountOf(result, 'living_student')}
          detail={student ? <FigureSource figure={student} /> : null}
        />
        <RequiredRow
          label={FUNDS_COMPONENT_LABELS.living_partner}
          amount={amountOf(result, 'living_partner')}
          detail={partner ? <FigureSource figure={partner} /> : null}
          control={
            readOnly ? (
              <span className="text-[13px]">
                {draft.partnerCount === 1 ? 'Partner included' : 'No partner'}
              </span>
            ) : (
              <SegmentedControl<'0' | '1'>
                size="sm"
                aria-label="Partner"
                value={draft.partnerCount === 1 ? '1' : '0'}
                onChange={(value) => onChange({ partnerCount: value === '1' ? 1 : 0 })}
                options={[
                  { value: '0', label: 'No partner' },
                  { value: '1', label: 'Partner' },
                ]}
              />
            )
          }
        />
        <RequiredRow
          label={FUNDS_COMPONENT_LABELS.living_child}
          amount={amountOf(result, 'living_child')}
          detail={child ? <FigureSource figure={child} /> : null}
          control={
            <Field label="Children" error={errors.childCount} className="w-32">
              <Input
                placeholder="0"
                inputMode="numeric"
                autoComplete="off"
                disabled={readOnly}
                value={draft.childCount}
                onChange={(event) => onChange({ childCount: event.target.value })}
              />
            </Field>
          }
        />
        <li className="grid gap-1 px-3 py-2.5">
          <span className="text-[13px] font-medium">{`Family members: rule ${familyRule.code}`}</span>
          <span className="text-muted-foreground text-[13px]">{familyRule.ruleEn}</span>
          {familyRule.behaviourEn ? (
            <span className="text-muted-foreground text-[13px]">{familyRule.behaviourEn}</span>
          ) : null}
          <span className="text-faint-foreground text-xs">
            {`Sources ${familyRule.sourceIds.join(', ')}, retrieved ${formatIsoDate(familyRule.retrievedOn)}. ${confidenceLabel(familyRule.confidence)}.`}
          </span>
          {familyRule.noteEn ? (
            <span className="text-faint-foreground text-xs">{familyRule.noteEn}</span>
          ) : null}
        </li>
        <RequiredRow
          label={FUNDS_COMPONENT_LABELS.tuition_first_year}
          amount={amountOf(result, 'tuition_first_year')}
          detail={
            <span className="text-faint-foreground text-xs">
              Entered by staff, from the offer or CoE.
            </span>
          }
          control={
            <MoneyField
              label="Tuition (AUD)"
              value={draft.tuition}
              error={errors.tuition}
              readOnly={readOnly}
              onChange={(tuition) => onChange({ tuition })}
            />
          }
        />
        <RequiredRow
          label={FUNDS_COMPONENT_LABELS.travel}
          amount={amountOf(result, 'travel')}
          detail={
            <span className="text-faint-foreground text-xs">
              Entered by staff. The pack has no sourced travel figure.
            </span>
          }
          control={
            <MoneyField
              label="Travel (AUD)"
              value={draft.travel}
              error={errors.travel}
              readOnly={readOnly}
              onChange={(travel) => onChange({ travel })}
            />
          }
        />
      </ul>
    </div>
  );
}

function RequiredRow({
  label,
  amount,
  detail,
  control,
}: {
  label: string;
  amount: string;
  detail: ReactNode;
  control?: ReactNode;
}) {
  return (
    <li className="grid gap-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
      <div className="grid min-w-0 gap-1">
        <span className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[13px] font-medium">{label}</span>
          <span className="tabular text-[13px] sm:hidden">{amount}</span>
        </span>
        {detail}
        {control ? <div className="mt-1">{control}</div> : null}
      </div>
      <span className="tabular hidden text-right text-[13px] sm:block">{amount}</span>
    </li>
  );
}

function MoneyField({
  label,
  value,
  error,
  readOnly,
  onChange,
}: {
  label: string;
  value: string;
  error: string | undefined;
  readOnly: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label} error={error} className="max-w-56">
      <Input
        placeholder={FIELD_EXAMPLES.amount}
        inputMode="decimal"
        autoComplete="off"
        className="tabular"
        disabled={readOnly}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

function EvidenceLines({
  studentId,
  lines,
  errors,
  readOnly,
  onChangeLine,
  onRemove,
}: {
  studentId: string;
  lines: readonly EvidenceDraft[];
  errors: NonNullable<FundsDraftErrors['lines']>;
  readOnly: boolean;
  onChangeLine: (key: number, next: Partial<EvidenceDraft>) => void;
  onRemove: (key: number) => void;
}) {
  const checklist = useQuery(checklistQueryOptions(studentId));
  const approved: ComboboxOption[] = (checklist.data?.checklist?.items ?? [])
    .filter((item) => item.status === 'approved' && item.currentDocument)
    .flatMap((item) =>
      item.currentDocument
        ? [
            {
              value: item.currentDocument.id,
              label: documentTypeName(item.documentType, item.nameEn),
              description:
                item.currentDocument.version === null
                  ? 'Approved'
                  : `Approved, version ${String(item.currentDocument.version)}`,
            },
          ]
        : [],
    );
  if (lines.length === 0) {
    return <p className="text-faint-foreground text-[13px]">No evidence lines yet.</p>;
  }
  return (
    <ul className="bg-background divide-y rounded-md border" aria-label="Evidence lines">
      {lines.map((line, index) => {
        const lineErrors = errors[line.key] ?? {};
        const number = index + 1;
        return (
          <li
            key={line.key}
            className="grid gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto_auto] sm:items-start"
          >
            <Field label={`Document ${String(number)}`} error={lineErrors.document}>
              <Combobox
                value={line.documentId}
                onChange={(documentId) => onChangeLine(line.key, { documentId })}
                options={approved}
                disabled={readOnly}
                placeholder="Choose an approved document"
                searchPlaceholder="Search approved documents"
                emptyText={
                  checklist.isError
                    ? 'Could not load the documents'
                    : 'No approved documents. Approve them on the Documents tab.'
                }
                loading={checklist.isPending}
                {...(line.documentId && !approved.some((option) => option.value === line.documentId)
                  ? { selectedLabel: 'A document that is no longer approved' }
                  : {})}
              />
            </Field>
            <Field label={`Amount ${String(number)}`} error={lineErrors.amount}>
              <Input
                placeholder={FIELD_EXAMPLES.amount}
                inputMode="decimal"
                autoComplete="off"
                className="tabular"
                disabled={readOnly}
                value={line.amount}
                onChange={(event) => onChangeLine(line.key, { amount: event.target.value })}
              />
            </Field>
            <Field label={`Currency ${String(number)}`}>
              {readOnly ? (
                <span className="text-[13px]">{line.currency}</span>
              ) : (
                <SegmentedControl<FundsCurrency>
                  size="sm"
                  value={line.currency}
                  onChange={(currency) => onChangeLine(line.key, { currency })}
                  options={FUNDS_CURRENCIES.map((currency) => ({
                    value: currency,
                    label: currency,
                  }))}
                />
              )}
            </Field>
            {readOnly ? null : (
              <Button
                variant="quiet"
                size="icon"
                className="sm:mt-6"
                aria-label={`Remove evidence line ${String(number)}`}
                onClick={() => onRemove(line.key)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function RateFields({
  draft,
  errors,
  readOnly,
  today,
  onChange,
}: {
  draft: FundsDraft;
  errors: FundsDraftErrors;
  readOnly: boolean;
  today: string;
  onChange: (next: Partial<FundsDraft>) => void;
}) {
  return (
    <div className="grid gap-3">
      <h3 className="text-sm font-medium">NPR to AUD rate</h3>
      <p className="text-muted-foreground text-[13px]">
        Needed when any evidence is in NPR. Enter the rate you read and the day you read it.
      </p>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label="NPR for 1 AUD" error={errors.rate}>
          <Input
            placeholder="Rate from your bank"
            inputMode="decimal"
            autoComplete="off"
            className="tabular"
            disabled={readOnly}
            value={draft.rate}
            onChange={(event) => onChange({ rate: event.target.value })}
          />
        </Field>
        <Field label="Rate read on" error={errors.ratedOn}>
          <DatePicker
            value={draft.ratedOn}
            onChange={(ratedOn) => onChange({ ratedOn })}
            max={today}
            presets={RATE_PRESETS}
            disabled={readOnly}
          />
        </Field>
      </div>
    </div>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
      <dt className="text-[13px]">{label}</dt>
      <dd className="tabular text-[13px] font-medium">{value}</dd>
    </div>
  );
}

function Totals({ calculation }: { calculation: ReturnType<typeof liveCalculation> }) {
  if (!calculation) {
    return (
      <FormMessage>
        The country pack is missing a living-cost figure, so the worksheet cannot be worked out.
        Tell the owner.
      </FormMessage>
    );
  }
  if (!calculation.ok) {
    return (
      <FormMessage>
        A living-cost figure in the country pack is not in AUD, so the amounts cannot be added. Tell
        the owner.
      </FormMessage>
    );
  }
  const { result } = calculation;
  const { evidence } = result;
  return (
    <div className="grid gap-3">
      <h3 className="text-sm font-medium">Totals</h3>
      <dl className="bg-background divide-y rounded-md border">
        <TotalRow label="Required" value={formatMoney(result.required.totalAudMinor, AUD)} />
        <TotalRow label="Evidence in AUD" value={formatMoney(evidence.audMinor, AUD)} />
        <TotalRow label="Evidence in NPR" value={formatMoney(evidence.nprMinor, 'NPR')} />
        <TotalRow
          label="NPR evidence in AUD"
          value={
            evidence.nprAsAudMinor === null
              ? 'Needs the rate'
              : formatMoney(evidence.nprAsAudMinor, AUD)
          }
        />
        <TotalRow
          label="Evidence total"
          value={
            evidence.totalAudMinor === null
              ? 'Needs the rate'
              : formatMoney(evidence.totalAudMinor, AUD)
          }
        />
      </dl>
      <Comparison result={result} />
    </div>
  );
}

/** The comparison in neutral words: what differs, never what it means for the visa. */
function Comparison({ result }: { result: FundsResult }) {
  if (result.status === 'rate_missing') {
    return (
      <p role="status" className="text-[13px]">
        <Badge tone="warning" dot>
          Rate needed
        </Badge>{' '}
        Enter the NPR to AUD rate to compare the NPR evidence with the amounts required.
      </p>
    );
  }
  if (result.status === 'shortfall') {
    return (
      <p role="status" className="text-[13px]">
        <Badge tone="warning" dot>
          Shortfall
        </Badge>{' '}
        {`The evidence entered is ${formatMoney(result.shortfallAudMinor ?? 0, AUD)} less than the amounts required by the pack figures and the amounts entered.`}
      </p>
    );
  }
  return (
    <p role="status" className="text-[13px]">
      <Badge tone="success" dot>
        No shortfall
      </Badge>{' '}
      The evidence entered is not less than the amounts required by the pack figures and the amounts
      entered.
    </p>
  );
}

function SavedLine({
  worksheet,
  savedNow,
  roleCanWrite,
  stageAllowsChange,
}: {
  worksheet: FundsWorksheet;
  savedNow: boolean;
  roleCanWrite: boolean;
  stageAllowsChange: boolean;
}) {
  const { saved } = worksheet;
  const lines: string[] = [];
  if (savedNow) lines.push('Saved just now.');
  else if (saved) {
    lines.push(
      `Last saved ${formatDateTime(saved.savedAt)} by ${saved.savedBy?.name ?? 'a former colleague'}, with pack version ${saved.pack.version}.`,
    );
    if (saved.exchangeRate) {
      lines.push(
        `Rate on the saved worksheet: ${formatRate(saved.exchangeRate.nprMinorPerAud)}, read ${formatIsoDate(saved.exchangeRate.ratedOn)}.`,
      );
    }
  } else lines.push('Not saved yet. The file cannot be signed off until a worksheet is saved.');
  if (!roleCanWrite) lines.push('Your role can read this worksheet but not change it.');
  else if (!stageAllowsChange) {
    lines.push(
      'This worksheet cannot change at this stage. It changes while the file is being prepared or further information is requested.',
    );
  }
  return (
    <div className="text-muted-foreground grid gap-1 text-[13px]">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}
