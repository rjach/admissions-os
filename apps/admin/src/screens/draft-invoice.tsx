import {
  addDays,
  addMonths,
  Button,
  Crumb,
  DatePicker,
  DescriptionList,
  Field,
  Input,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Skeleton,
  Switch,
  toast,
  todayIso,
} from '@aos/ui';
import {
  MAX_PLATFORM_INVOICE_LINES,
  MAX_PLATFORM_LINE_QUANTITY,
  pricePlatformLines,
  type PlatformLineInput,
} from '@aos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Plus, Trash2 } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { FormError, issueFor } from '@/components/form-error';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState, NoRecordsState } from '@/components/states';
import { tenantQuery } from '@/lib/admin-api';
import {
  billingChanges,
  billingKeys,
  platformVatQuery,
  tenantBillingQuery,
} from '@/lib/billing-api';
import { formatBasisPoints, formatMoney, parseAmountToMinor } from '@/lib/format';

const CURRENCY = 'NPR';

interface LineDraft {
  key: string;
  description: string;
  quantity: string;
  unitAmount: string;
}

type LineProblems = Partial<Record<'description' | 'quantity' | 'unitAmount', string>>;

const emptyLine = (): LineDraft => ({
  key: crypto.randomUUID(),
  description: '',
  quantity: '1',
  unitAmount: '',
});

function quantityOf(text: string): number | null {
  const quantity = Number(text);
  return Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_PLATFORM_LINE_QUANTITY
    ? quantity
    : null;
}

function lineProblems(line: LineDraft): LineProblems {
  return {
    ...(line.description.trim() ? {} : { description: 'Describe the line' }),
    ...(quantityOf(line.quantity) === null
      ? { quantity: `A whole number from 1 to ${String(MAX_PLATFORM_LINE_QUANTITY)}` }
      : {}),
    ...(parseAmountToMinor(line.unitAmount) === null
      ? { unitAmount: 'An amount in rupees, such as 4500 or 4500.50' }
      : {}),
  };
}

const hasProblems = (problems: LineProblems) => Object.keys(problems).length > 0;

/** The lines filled in completely enough to price; the others are left out of the figures. */
function priceableLines(lines: readonly LineDraft[]): PlatformLineInput[] {
  return lines.flatMap((line) => {
    const quantity = quantityOf(line.quantity);
    const unitAmountMinor = parseAmountToMinor(line.unitAmount);
    if (quantity === null || unitAmountMinor === null) return [];
    return [{ description: line.description, quantity, unitAmountMinor }];
  });
}

/**
 * VAT and the total of the lines entered here, worked out as the API will
 * (half up per line, from the np pack's rate), so finance sees them before
 * saving. The plan line is priced by the API when the draft is saved.
 */
function DraftTotals({ lines, planLine }: { lines: readonly LineDraft[]; planLine: boolean }) {
  const vat = useQuery(platformVatQuery);
  const planNote = planLine
    ? 'The plan line is priced when the draft is saved and is not in these figures.'
    : null;
  if (vat.isPending) {
    return (
      <div role="status" aria-label="Loading the VAT rate" className="p-4 sm:p-5">
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (vat.isError) {
    return (
      <p role="alert" className="text-destructive p-4 text-[13px] sm:p-5">
        Could not load the VAT rate. The draft still works it out when it is saved.
      </p>
    );
  }
  const { rateBasisPoints, packCode, packVersion } = vat.data;
  if (rateBasisPoints === null) {
    return (
      <p role="alert" className="text-destructive p-4 text-[13px] sm:p-5">
        {`The VAT rate is not in the ${packCode} country pack (version ${packVersion}) yet, so a draft cannot be saved.`}
      </p>
    );
  }
  const priced = pricePlatformLines(priceableLines(lines), rateBasisPoints);
  return (
    <div className="grid gap-2">
      <DescriptionList
        items={[
          { label: 'Lines before VAT', value: formatMoney(priced.subtotalMinor, CURRENCY) },
          {
            label: `VAT at ${formatBasisPoints(rateBasisPoints)}`,
            value: formatMoney(priced.vatMinor, CURRENCY),
          },
          { label: 'Total of these lines', value: formatMoney(priced.totalMinor, CURRENCY) },
        ]}
      />
      <p className="text-muted-foreground px-4 pb-4 text-[13px] sm:px-5">
        {`VAT from the ${packCode} country pack, version ${packVersion}, rounded half up on each line. ${planNote ?? ''}`.trim()}
      </p>
    </div>
  );
}

function LineEditor({
  line,
  index,
  checked,
  apiError,
  onChange,
  onRemove,
}: {
  line: LineDraft;
  index: number;
  checked: boolean;
  apiError: unknown;
  onChange: (line: LineDraft) => void;
  onRemove: () => void;
}) {
  const problems = checked ? lineProblems(line) : {};
  const path = (field: string) => `body.lines.${String(index)}.${field}`;
  const quantity = quantityOf(line.quantity);
  const unit = parseAmountToMinor(line.unitAmount);
  const number = String(index + 1);
  return (
    <fieldset className="grid gap-3 border-b pb-4 last:border-b-0">
      <legend className="sr-only">{`Line ${number}`}</legend>
      <div className="flex items-end gap-2">
        <Field
          label={`Line ${number} description`}
          className="flex-1"
          error={problems.description ?? issueFor(apiError, path('description'))}
        >
          <Input
            autoComplete="off"
            maxLength={200}
            placeholder="For example: Growth plan, pro rata from 15 Jan"
            value={line.description}
            onChange={(event) => onChange({ ...line, description: event.target.value })}
          />
        </Field>
        <Button
          type="button"
          variant="quiet"
          size="icon"
          aria-label={`Remove line ${number}`}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Quantity" error={problems.quantity ?? issueFor(apiError, path('quantity'))}>
          <Input
            inputMode="numeric"
            className="tabular"
            value={line.quantity}
            onChange={(event) =>
              onChange({ ...line, quantity: event.target.value.replace(/\D/g, '') })
            }
          />
        </Field>
        <Field
          label="Unit amount"
          error={problems.unitAmount ?? issueFor(apiError, path('unitAmountMinor'))}
        >
          <Input
            inputMode="decimal"
            placeholder="0.00"
            className="tabular pl-14"
            leading={<span className="text-xs font-medium">{CURRENCY}</span>}
            value={line.unitAmount}
            onChange={(event) =>
              onChange({ ...line, unitAmount: event.target.value.replace(/[^\d.,]/g, '') })
            }
          />
        </Field>
        <div className="col-span-2 grid content-end gap-2 sm:col-span-1">
          <p className="text-muted-foreground text-[13px]">Before VAT</p>
          <p className="tabular flex h-(--control-h) items-center text-[13px] font-medium">
            {quantity !== null && unit !== null ? formatMoney(quantity * unit, CURRENCY) : '—'}
          </p>
        </div>
      </div>
    </fieldset>
  );
}

function DraftForm({ organisationId, planLabel }: { organisationId: string; planLabel: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const today = todayIso();
  const [periodStart, setPeriodStart] = useState(today);
  const [periodEnd, setPeriodEnd] = useState(addDays(addMonths(today, 1), -1));
  const [planLine, setPlanLine] = useState(true);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const draft = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      billingChanges.draftInvoice(organisationId, body),
    onSuccess: async (result) => {
      toast.success('Draft saved', {
        description: 'Check the lines and VAT, then issue it. The tenant sees nothing until then.',
      });
      await queryClient.invalidateQueries({ queryKey: billingKeys.invoiceLists });
      await navigate({ to: '/invoices/$invoiceId', params: { invoiceId: result.invoiceId } });
    },
  });

  const periodError =
    periodEnd < periodStart ? 'The period must end on or after its start' : undefined;
  const nothingToBill = !planLine && lines.length === 0;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    const linesValid = lines.every((line) => !hasProblems(lineProblems(line)));
    if (periodError || nothingToBill || !linesValid || reasonError(reason)) return;
    draft.mutate({
      periodStart,
      periodEnd,
      planLine,
      lines: lines.map((line) => ({
        description: line.description.trim(),
        quantity: quantityOf(line.quantity) ?? 0,
        unitAmountMinor: parseAmountToMinor(line.unitAmount) ?? 0,
      })),
      reason,
    });
  }

  const updateLine = (key: string, next: LineDraft) =>
    setLines((current) => current.map((line) => (line.key === key ? next : line)));

  return (
    <form noValidate onSubmit={submit} className="grid gap-8">
      <Section title="Period">
        <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <Field label="From" error={issueFor(draft.error, 'body.periodStart')}>
            <DatePicker value={periodStart} onChange={setPeriodStart} />
          </Field>
          <Field
            label="To"
            error={(checked ? periodError : undefined) ?? issueFor(draft.error, 'body.periodEnd')}
          >
            <DatePicker value={periodEnd} onChange={setPeriodEnd} min={periodStart} />
          </Field>
        </div>
      </Section>

      <Section
        title="Lines"
        description="Amounts are before VAT. VAT and the total are worked out below as you type; check them again on the draft before you issue."
      >
        <div className="grid gap-4 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="grid gap-1">
              <label htmlFor="plan-line" className="text-[13px] font-medium">
                Plan line
              </label>
              <p id="plan-line-hint" className="text-muted-foreground text-[13px]">
                {`${planLabel} at its per-branch price, or the custom price while it lasts, for each open branch.`}
              </p>
            </div>
            <Switch
              id="plan-line"
              aria-describedby="plan-line-hint"
              checked={planLine}
              onCheckedChange={setPlanLine}
            />
          </div>
          {lines.map((line, index) => (
            <LineEditor
              key={line.key}
              line={line}
              index={index}
              checked={checked}
              apiError={draft.error}
              onChange={(next) => updateLine(line.key, next)}
              onRemove={() =>
                setLines((current) => current.filter((item) => item.key !== line.key))
              }
            />
          ))}
          {checked && nothingToBill ? (
            <p role="alert" className="text-destructive text-[13px]">
              Add the plan line or at least one line.
            </p>
          ) : null}
          <div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={lines.length >= MAX_PLATFORM_INVOICE_LINES}
              onClick={() => setLines((current) => [...current, emptyLine()])}
            >
              <Plus aria-hidden="true" />
              Add a line
            </Button>
          </div>
          <p className="text-muted-foreground text-[13px]">
            A pro-rata upgrade is entered here as a line by hand. Nothing is worked out pro rata.
          </p>
        </div>
      </Section>

      <Section title="VAT and total">
        <DraftTotals lines={lines} planLine={planLine} />
      </Section>

      <div className="grid gap-4">
        <ReasonField
          value={reason}
          onChange={setReason}
          error={
            (checked ? reasonError(reason) : undefined) ?? issueFor(draft.error, 'body.reason')
          }
          placeholder="For example: January invoice, two branches"
        />
        <FormError error={draft.error} />
        <div className="flex justify-end gap-2 border-t pt-4">
          <Button variant="secondary" asChild>
            <Link to="/tenants/$organisationId/billing" params={{ organisationId }}>
              Cancel
            </Link>
          </Button>
          <Button type="submit" pending={draft.isPending}>
            {draft.isPending ? 'Saving draft' : 'Save draft'}
          </Button>
        </div>
      </div>
    </form>
  );
}

/**
 * Draft one of our NPR VAT invoices to a tenant. Nothing is numbered and the
 * tenant sees nothing until finance checks the draft and issues it.
 */
export function DraftInvoiceScreen({ organisationId }: { organisationId: string }) {
  const tenant = useQuery(tenantQuery(organisationId));
  const billing = useQuery(tenantBillingQuery(organisationId));
  const name = tenant.data?.organisation.name ?? 'Tenant';
  const crumbs = (
    <>
      <Crumb>
        <Link to="/tenants">Tenants</Link>
      </Crumb>
      <Crumb>
        <Link to="/tenants/$organisationId/billing" params={{ organisationId }}>
          {name}
        </Link>
      </Crumb>
      <Crumb current>New invoice</Crumb>
    </>
  );

  if (tenant.isPending || billing.isPending) {
    return (
      <Page crumbs={crumbs} width="narrow">
        <ListSkeleton rows={5} label="Loading invoice form" />
      </Page>
    );
  }
  if (tenant.isError || billing.isError) {
    const failed = tenant.isError ? tenant : billing;
    return (
      <Page crumbs={crumbs} width="narrow">
        <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
      </Page>
    );
  }

  const subscription = billing.data.subscription;
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="New invoice"
        description={`A draft VAT invoice to ${name}, in NPR. It gets a number only when you issue it.`}
      />
      {subscription?.billingRail === 'npr' ? (
        <DraftForm
          organisationId={organisationId}
          planLabel={subscription.planName ?? subscription.planCode}
        />
      ) : (
        <NoRecordsState
          title="This tenant is not billed by NPR invoice"
          description={
            subscription
              ? 'It pays by card through Dodo. Dodo sends its own receipts.'
              : 'It has no subscription. Set a plan before drafting an invoice.'
          }
        />
      )}
    </Page>
  );
}
