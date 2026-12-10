import {
  type BillingInvoiceDetail,
  type BillingParty,
  type PlatformBankDetails,
} from '@aos/shared';
import { formatIsoDate } from '@aos/ui';
import { formatBasisPoints } from '@/lib/fees-labels';
import { formatDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { PAYMENT_STATUS_LABELS } from '@/lib/billing-labels';

const CELL = 'px-3 py-2 text-right tabular';
const HEAD = 'text-muted-foreground px-3 py-2 text-right text-xs font-medium';
/**
 * A seller or buyer as printed on the invoice when it was issued; never today's
 * details. A detail that is missing is left out: a printed invoice never says "Not set".
 */
function PartyBlock({ heading, party }: { heading: string; party: BillingParty | null }) {
  if (!party) return null;
  return (
    <div className="grid gap-0.5 text-[13px]">
      <p className="text-muted-foreground text-xs">{heading}</p>
      <p className="font-semibold break-words">{party.name}</p>
      {party.panNumber ? <p>{`PAN: ${party.panNumber}`}</p> : null}
      {party.address ? <p className="break-words whitespace-pre-wrap">{party.address}</p> : null}
    </div>
  );
}

/** Our bank account as copied onto the invoice when it was issued. */
function PayTo({ bank }: { bank: PlatformBankDetails }) {
  return (
    <div className="grid gap-0.5 text-[13px]">
      <p className="text-muted-foreground text-xs">Pay to</p>
      <p className="font-semibold break-words">{bank.accountName}</p>
      <p className="break-words">{`${bank.bankName}, ${bank.branch}`}</p>
      <p className="tabular">{`Account number: ${bank.accountNumber}`}</p>
    </div>
  );
}

interface InvoiceFact {
  label: string;
  value: string;
}

/** Date, due date, period and status, leaving out what the invoice does not have yet. */
function factsOf(invoice: BillingInvoiceDetail): InvoiceFact[] {
  const facts: InvoiceFact[] = [];
  if (invoice.issuedAt) facts.push({ label: 'Date', value: formatDate(invoice.issuedAt) });
  if (invoice.dueOn) facts.push({ label: 'Due', value: formatIsoDate(invoice.dueOn) });
  facts.push(
    {
      label: 'Period',
      value: `${formatIsoDate(invoice.periodStart)} to ${formatIsoDate(invoice.periodEnd)}`,
    },
    { label: 'Status', value: PAYMENT_STATUS_LABELS[invoice.paymentStatus] },
  );
  return facts;
}

function TotalRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-end gap-6 px-3 py-2">
      <dt
        className={
          strong ? 'text-[13px] font-semibold' : 'text-muted-foreground text-xs font-medium'
        }
      >
        {label}
      </dt>
      <dd
        className={
          strong ? 'tabular min-w-28 text-right font-semibold' : 'tabular min-w-28 text-right'
        }
      >
        {value}
      </dd>
    </div>
  );
}

function InvoiceLines({ invoice }: { invoice: BillingInvoiceDetail }) {
  const money = (minor: number) => formatMoney(minor, invoice.currency);
  return (
    <div className="grid min-w-0">
      {/* The lines may scroll sideways on a phone; the totals never do, so they sit below.
          `relative`: anything absolute inside stays clipped by the strip (L-009). */}
      <div
        role="region"
        aria-label="Lines on this invoice"
        tabIndex={0}
        className="focus-visible:ring-ring/40 relative overflow-x-auto rounded-md outline-none focus-visible:ring-2"
      >
        <table className="w-full min-w-[32rem] text-[13px]">
          <caption className="sr-only">Lines on this invoice</caption>
          <thead className="border-b">
            <tr>
              <th scope="col" className={`${HEAD} text-left`}>
                Description
              </th>
              <th scope="col" className={HEAD}>
                Quantity
              </th>
              <th scope="col" className={HEAD}>
                Unit price
              </th>
              <th scope="col" className={HEAD}>
                VAT
              </th>
              <th scope="col" className={HEAD}>
                Amount
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {invoice.lines.map((line, index) => (
              <tr key={`${line.description}-${String(index)}`}>
                <td className="px-3 py-2 break-words">{line.description}</td>
                <td className={CELL}>{line.quantity}</td>
                <td className={CELL}>{money(line.unitAmountMinor)}</td>
                <td className={CELL}>{money(line.vatMinor)}</td>
                <td className={CELL}>{money(line.amountMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl role="group" aria-label="Totals" className="border-t text-[13px]">
        <TotalRow label="Subtotal" value={money(invoice.subtotalMinor)} />
        <TotalRow
          label={`VAT at ${formatBasisPoints(invoice.vatRateBasisPoints)}`}
          value={money(invoice.vatMinor)}
        />
        <TotalRow label="Total" value={money(invoice.totalMinor)} strong />
        {invoice.creditedMinor > 0 ? (
          <TotalRow label="Credit notes" value={money(invoice.creditedMinor)} />
        ) : null}
        <TotalRow label="Received" value={money(invoice.receivedMinor)} />
        <TotalRow label="Outstanding" value={money(invoice.outstandingMinor)} />
      </dl>
    </div>
  );
}

function Payments({ invoice }: { invoice: BillingInvoiceDetail }) {
  if (invoice.payments.length === 0) return null;
  return (
    <div className="grid gap-2">
      <h2 className="text-[13px] font-medium">Payments received</h2>
      <ul className="divide-y text-[13px]">
        {invoice.payments.map((payment) => (
          <li key={payment.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="tabular">{formatIsoDate(payment.receivedOn)}</span>
            <span className="text-muted-foreground min-w-0 flex-1 break-words">
              {`${payment.bankName}, reference ${payment.bankReference}`}
            </span>
            <span className="tabular">{formatMoney(payment.amountMinor, payment.currency)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CreditNotes({ invoice }: { invoice: BillingInvoiceDetail }) {
  if (invoice.creditNotes.length === 0) return null;
  return (
    <div className="grid gap-2">
      <h2 className="text-[13px] font-medium">Credit notes</h2>
      <ul className="divide-y text-[13px]">
        {invoice.creditNotes.map((note) => (
          <li key={note.id} className="grid gap-0.5 py-2">
            <span className="flex flex-wrap items-center gap-x-3">
              <span className="tabular font-medium">{note.number}</span>
              <span className="text-muted-foreground tabular flex-1">
                {formatDate(note.issuedAt)}
              </span>
              <span className="tabular">{formatMoney(note.totalMinor, note.currency)}</span>
            </span>
            <span className="text-muted-foreground break-words">{`Reason: ${note.reason}`}</span>
            <span className="text-muted-foreground tabular text-xs">
              {`Of which VAT ${formatMoney(note.vatMinor, note.currency)}`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * One of Admissions OS's VAT invoices to the organisation, in the shape it
 * prints: seller and buyer as issued, lines, VAT, totals, payments and credit
 * notes. Printed through the browser; there is no PDF.
 */
export function PlatformInvoice({ invoice }: { invoice: BillingInvoiceDetail }) {
  const number = invoice.number ?? 'Invoice';
  return (
    <article
      aria-label={`Invoice ${number}`}
      className="bg-card shadow-raised grid gap-6 rounded-lg p-4 sm:p-8 print:rounded-none print:p-0 print:shadow-none"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <PartyBlock heading="From" party={invoice.seller} />
        <div className="grid gap-0.5 text-right">
          <p className="text-xl font-semibold tracking-tight">VAT invoice</p>
          <p className="tabular text-[13px]">{number}</p>
        </div>
      </header>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PartyBlock heading="To" party={invoice.buyer} />
        {invoice.sellerBank ? <PayTo bank={invoice.sellerBank} /> : null}
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-4">
        {factsOf(invoice).map((fact) => (
          <div key={fact.label} className="grid gap-0.5">
            <dt className="text-muted-foreground text-xs">{fact.label}</dt>
            <dd className="tabular break-words">{fact.value}</dd>
          </div>
        ))}
      </dl>
      <InvoiceLines invoice={invoice} />
      <Payments invoice={invoice} />
      <CreditNotes invoice={invoice} />
    </article>
  );
}
