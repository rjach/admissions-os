import { invoiceTotals, FEE_CURRENCY } from '@aos/shared';
import type { ReactNode } from 'react';
import { formatBasisPoints } from '@/lib/fees-labels';
import { formatMoney } from '@/lib/money';
import { quoteTotals, type QuoteCost, type QuoteFeeLine } from '@/lib/quote';

function Row({
  label,
  note,
  amount,
  strong = false,
}: {
  label: string;
  note?: string | undefined;
  amount: string;
  strong?: boolean;
}) {
  return (
    <li className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className={strong ? 'font-semibold' : undefined}>{label}</p>
        {note ? <p className="text-muted-foreground mt-0.5 text-xs break-words">{note}</p> : null}
      </div>
      <p className={`tabular shrink-0 ${strong ? 'font-semibold' : ''}`}>{amount}</p>
    </li>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <h3 className="text-muted-foreground text-xs font-medium">{title}</h3>
      <ul aria-label={title} className="divide-y border-y">
        {children}
      </ul>
    </div>
  );
}

function refundNote(refusalRefundBps: number): string | undefined {
  if (refusalRefundBps === 0) return undefined;
  return `If the student visa is refused: ${formatBasisPoints(refusalRefundBps)} of what was paid for this fee is refunded.`;
}

/** The quote as it prints: what each thing costs, who is paid, and where each figure came from. */
export function QuoteDocument({
  organisationName,
  vatNumber,
  forName,
  date,
  fees,
  vatRateBasisPoints,
  costs,
}: {
  organisationName: string;
  vatNumber: string | null;
  forName: string;
  date: string;
  fees: readonly QuoteFeeLine[];
  vatRateBasisPoints: number | null;
  costs: readonly QuoteCost[];
}) {
  const feeTotals = invoiceTotals(fees);
  const npr = (amountMinor: number) => formatMoney(amountMinor, FEE_CURRENCY);
  return (
    <article
      aria-label="Quote"
      className="bg-card shadow-raised grid gap-6 rounded-lg p-4 text-[13px] sm:p-8 print:rounded-none print:p-0 print:shadow-none"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-0.5">
          <p className="text-base font-semibold">{organisationName}</p>
          {vatNumber ? <p>{`VAT number (PAN): ${vatNumber}`}</p> : null}
        </div>
        <div className="grid gap-0.5 text-right">
          <p className="text-xl font-semibold tracking-tight">Quote</p>
          <p className="tabular">{date}</p>
        </div>
      </header>
      {forName ? <p className="break-words">{`For: ${forName}`}</p> : null}
      {fees.length > 0 ? (
        <Group title="Our fees">
          {fees.map((fee) => (
            <Row
              key={fee.id}
              label={fee.name}
              note={refundNote(fee.refusalRefundBps)}
              amount={npr(fee.amountMinor)}
            />
          ))}
          {feeTotals.vatMinor > 0 && vatRateBasisPoints !== null ? (
            <Row
              label={`VAT at ${formatBasisPoints(vatRateBasisPoints)}`}
              amount={npr(feeTotals.vatMinor)}
            />
          ) : null}
          <Row label="Our fees in total" amount={npr(feeTotals.totalMinor)} strong />
        </Group>
      ) : null}
      {costs.length > 0 ? (
        <Group title="Paid to others">
          {costs.map((cost) => (
            <Row
              key={cost.label}
              label={cost.label}
              note={cost.note}
              amount={formatMoney(cost.amountMinor, cost.currency)}
            />
          ))}
        </Group>
      ) : null}
      <Group title="Total for what is listed">
        {quoteTotals(fees, costs).map((total) => (
          <Row
            key={total.currency}
            label={`Total in ${total.currency}`}
            amount={formatMoney(total.amountMinor, total.currency)}
            strong
          />
        ))}
      </Group>
      <div className="text-muted-foreground grid gap-1 text-xs leading-relaxed">
        <p>
          This is a quote, not an agreement, an invoice or a receipt. Tuition, living costs and any
          cost not listed here are not in it.
        </p>
        <p>
          Amounts paid to others are set by them and can change. Check the official site before you
          pay.
        </p>
        <p>A quote says nothing about whether a visa or an admission will be given.</p>
        <p>Our fees are received by bank or digital channel only. No cash is accepted.</p>
      </div>
    </article>
  );
}
