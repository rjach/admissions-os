import { can, FEE_CURRENCY, type ToolReference } from '@aos/shared';
import {
  FIELD_EXAMPLES,
  CheckboxGroup,
  Field,
  formatIsoDate,
  FormMessage,
  Input,
  Page,
  PageHeader,
  SegmentedControl,
  Section,
  todayIso,
} from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { PrintButton } from '@/components/fees/printable';
import { PageLoading, PageError, PageNoAccess } from '@/components/page-states';
import { NoRecordsState } from '@/components/states';
import { QuoteDocument } from '@/components/tools/quote-document';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import { schedulePickerQueryOptions, vatTermsQueryOptions } from '@/lib/fees-api';
import { formatMoney } from '@/lib/money';
import { NOC_PORTAL, VISA_FEES_PAGE } from '@/lib/official-links';
import { quoteFeeLines, readCost, type QuoteCost } from '@/lib/quote';
import { toolReferenceQueryOptions } from '@/lib/tools-api';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_authed/tools/quote')({
  head: () => pageHead('Quote builder', 'Tools'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'fee.read')) return;
    await Promise.all([
      context.queryClient.query(schedulePickerQueryOptions),
      context.queryClient.query(vatTermsQueryOptions),
      context.queryClient.query(toolReferenceQueryOptions()),
    ]);
  },
  pendingComponent: () => (
    <PageLoading
      crumbs={toolCrumbs('Quote builder')}
      label="Loading the quote builder"
      width="narrow"
    />
  ),
  errorComponent: ({ error }) => (
    <PageError crumbs={toolCrumbs('Quote builder')} error={error} width="narrow" />
  ),
  component: QuoteScreen,
});

type GovernmentCharge = 'noc' | 'visa';
type Currency = 'NPR' | 'AUD';

const CURRENCY_OPTIONS = [
  { value: 'NPR', label: 'NPR' },
  { value: 'AUD', label: 'AUD' },
] as const;

/** Costs no country pack holds, so the person types what the provider quoted. */
const TYPED_COSTS = [
  { id: 'cover', label: 'Health insurance (OSHC)', currency: 'AUD' },
  { id: 'exam', label: 'Health examination', currency: 'NPR' },
] as const;

type TypedCostId = (typeof TYPED_COSTS)[number]['id'];
type TypedCosts = Record<TypedCostId, { text: string; currency: Currency }>;

function emptyTypedCosts(): TypedCosts {
  const [cover, exam] = TYPED_COSTS;
  return {
    cover: { text: '', currency: cover.currency },
    exam: { text: '', currency: exam.currency },
  };
}

/**
 * The government charges that may go on a quote: a settled figure from a pack
 * that is not past its review date. Each prints the official address, because
 * the quote leaves the office without the links on screen.
 */
function governmentCharges(reference: ToolReference) {
  const charges = [
    {
      id: 'noc' as const,
      label: 'NOC fee',
      official: NOC_PORTAL,
      caution: '',
      ...reference.noc,
    },
    {
      id: 'visa' as const,
      label: 'Student visa application charge (main applicant)',
      official: VISA_FEES_PAGE,
      caution: ' The amount can differ for some applicants. Family members are not included.',
      ...reference.visaCharge,
    },
  ];
  return charges.flatMap(({ id, label, official, caution, fee, pack, sources }) => {
    if (!fee || pack.reviewOverdue) return [];
    const unofficial = sources.some((source) => source.type === 'primary')
      ? ''
      : ' From a source that is not official.';
    const draft = pack.status === 'draft' ? ' Not yet confirmed.' : '';
    const note = `Read on ${formatIsoDate(fee.retrievedOn)}.${unofficial}${draft}${caution} Check the official site: ${official.url}`;
    return [{ id, label, amountMinor: fee.amountMinor, currency: fee.currency, note }];
  });
}

/**
 * `/tools/quote`: what a student would pay, from the fee schedule and the
 * country packs. Nothing is saved, and nothing typed here leaves the browser.
 */
function QuoteScreen() {
  const session = Route.useRouteContext({ select: (context) => context.session });
  const crumbs = toolCrumbs('Quote builder');
  const allowed = can(session.role, 'fee.read');
  const schedule = useQuery({ ...schedulePickerQueryOptions, enabled: allowed });
  const vatTerms = useQuery({ ...vatTermsQueryOptions, enabled: allowed });
  const reference = useQuery({ ...toolReferenceQueryOptions(), enabled: allowed });
  const [forName, setForName] = useState('');
  const [feeIds, setFeeIds] = useState<string[]>([]);
  const [chargeIds, setChargeIds] = useState<GovernmentCharge[]>([]);
  const [typed, setTyped] = useState(emptyTypedCosts);

  if (!allowed) return <PageNoAccess crumbs={crumbs} />;
  if (!schedule.data || !vatTerms.data || !reference.data) {
    return <PageLoading crumbs={crumbs} label="Loading the quote builder" width="narrow" />;
  }

  const items = schedule.data.items;
  const rate = vatTerms.data.rateBasisPoints;
  const chosenItems = items.filter((item) => feeIds.includes(item.id));
  const fees = quoteFeeLines(chosenItems, rate);
  const vatBlocked =
    vatTerms.data.unavailableReason === 'rate_unavailable' &&
    chosenItems.some((item) => item.vatApplies);

  const charges = governmentCharges(reference.data);
  const typedReadings = TYPED_COSTS.map((cost) => ({
    ...cost,
    ...typed[cost.id],
    reading: readCost(typed[cost.id].text),
  }));
  const costs: QuoteCost[] = [
    ...charges.filter((charge) => chargeIds.includes(charge.id)),
    ...typedReadings.flatMap(({ label, currency, reading }) =>
      'amountMinor' in reading && reading.amountMinor !== null
        ? [
            {
              label,
              currency,
              amountMinor: reading.amountMinor,
              note: 'An estimate we entered. Confirm it with the provider.',
            },
          ]
        : [],
    ),
  ];
  const hasTypedError = typedReadings.some((cost) => 'error' in cost.reading);
  const isEmpty = fees.length === 0 && costs.length === 0;
  const ready = !isEmpty && !vatBlocked && !hasTypedError;

  return (
    <Page crumbs={crumbs} width="narrow">
      <div className="print:hidden">
        <PageHeader
          title="Quote builder"
          description="Show a student what they would pay. Nothing here is saved, and a quote is not an invoice."
          actions={ready ? <PrintButton /> : null}
        />
      </div>
      <div className="grid gap-8">
        <div className="grid gap-8 print:hidden">
          <Field label="Name on the quote" aside="Optional" hint="Printed on the quote only.">
            <Input
              placeholder={FIELD_EXAMPLES.personName}
              autoComplete="off"
              maxLength={120}
              value={forName}
              onChange={(event) => setForName(event.target.value)}
            />
          </Field>
          {items.length > 0 ? (
            <CheckboxGroup
              legend="Fees from your schedule"
              value={feeIds}
              onChange={setFeeIds}
              options={items.map((item) => ({
                value: item.id,
                label: item.name,
                description: `${formatMoney(item.amountMinor, FEE_CURRENCY)}${item.vatApplies && rate !== null ? ', plus VAT' : ''}`,
              }))}
            />
          ) : (
            <Section title="Fees from your schedule">
              <NoRecordsState
                title="No fees in the schedule yet"
                description="The owner or finance adds fees under Fees, Schedule."
              />
            </Section>
          )}
          {charges.length > 0 ? (
            <CheckboxGroup
              legend="Government charges"
              value={chargeIds}
              onChange={setChargeIds}
              options={charges.map((charge) => ({
                value: charge.id,
                label: charge.label,
                description: `${formatMoney(charge.amountMinor, charge.currency)}. ${charge.note}`,
              }))}
            />
          ) : null}
          {charges.length < 2 ? (
            <p className="text-muted-foreground text-[13px]">
              A government charge is missing here when we have no current figure for it. Check the
              official site.
            </p>
          ) : null}
          <Section
            title="Other costs"
            description="Enter the amount the provider quoted. Leave it empty to leave it out."
          >
            <div className="grid gap-5 p-4">
              {typedReadings.map((cost) => (
                <div
                  key={cost.id}
                  className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]"
                >
                  <Field
                    label={cost.label}
                    error={'error' in cost.reading ? cost.reading.error : undefined}
                  >
                    <Input
                      placeholder={FIELD_EXAMPLES.amount}
                      inputMode="decimal"
                      autoComplete="off"
                      className="tabular"
                      value={cost.text}
                      onChange={(event) =>
                        setTyped((previous) => ({
                          ...previous,
                          [cost.id]: { ...previous[cost.id], text: event.target.value },
                        }))
                      }
                    />
                  </Field>
                  <SegmentedControl
                    className="sm:mt-[1.3125rem]"
                    aria-label={`Currency of ${cost.label}`}
                    value={cost.currency}
                    options={CURRENCY_OPTIONS}
                    onChange={(currency) =>
                      setTyped((previous) => ({
                        ...previous,
                        [cost.id]: { ...previous[cost.id], currency },
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          </Section>
        </div>
        {vatBlocked ? (
          <FormMessage>
            The quote cannot carry VAT until the VAT rate is confirmed in the Nepal country pack.
            Untick the fees that charge VAT to print it now.
          </FormMessage>
        ) : ready ? (
          <QuoteDocument
            organisationName={session.organisation.name}
            vatNumber={vatTerms.data.vatNumber}
            forName={forName.trim()}
            date={formatIsoDate(todayIso())}
            fees={fees}
            vatRateBasisPoints={rate}
            costs={costs}
          />
        ) : (
          <div className="print:hidden">
            <NoRecordsState
              title={hasTypedError ? 'An amount needs correcting' : 'Nothing in the quote yet'}
              description={
                hasTypedError
                  ? 'Correct the amount above to see the quote.'
                  : 'Tick a fee or enter a cost and the quote appears here.'
              }
            />
          </div>
        )}
      </div>
    </Page>
  );
}
