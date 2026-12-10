import { formatIsoDate } from '@aos/ui';
import type { AdminPlatformInvoiceDetail, BillingParty, PlatformBankDetails } from '@aos/shared';
import { invoiceStanding } from '@/lib/billing-labels';
import { formatBasisPoints, formatDate, formatMoney } from '@/lib/format';

const CELL = 'px-3 py-2 text-right tabular';
const HEAD = 'text-muted-foreground px-3 py-2 text-right text-xs font-medium';
const SET_ON_ISSUE = 'Filled in when issued';

/**
 * A seller or buyer as printed when the invoice was issued; never today's
 * details. A missing PAN is left out, as on the tenant's copy; a draft warns
 * about it before Issue.
 */
function PartyBlock({ heading, party }: { heading: string; party: BillingParty | null }) {
  return (
    <div className="grid gap-0.5 text-[13px]">
      <p className="text-muted-foreground text-xs">{heading}</p>
      <p className="font-semibold break-words">{party?.name ?? SET_ON_ISSUE}</p>
      {party?.panNumber ? <p>{`PAN: ${party.panNumber}`}</p> : null}
      {party?.address ? <p className="break-words whitespace-pre-wrap">{party.address}</p> : null}
    </div>
  );
}

/** Our bank account as copied onto the invoice when it was issued. */
function PayTo({ bank }: { bank: PlatformBankDetails | null }) {
  return (
    <div className="grid gap-0.5 text-[13px]">
      <p className="text-muted-foreground text-xs">Pay to</p>
      {bank ? (
        <>
          <p className="font-semibold break-words">{bank.accountName}</p>
          <p className="break-words">{`${bank.bankName}, ${bank.branch}`}</p>
          <p className="tabular">{`Account number: ${bank.accountNumber}`}</p>
        </>
      ) : (
        <p className="font-semibold">{SET_ON_ISSUE}</p>
      )}
    </div>
  );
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

function InvoiceLines({ invoice }: { invoice: AdminPlatformInvoiceDetail }) {
  const money = (minor: number) => formatMoney(minor, invoice.currency);
  const issued = invoice.status === 'issued';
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
        {issued && invoice.creditedMinor > 0 ? (
          <TotalRow label="Credit notes" value={money(invoice.creditedMinor)} />
        ) : null}
        {issued ? <TotalRow label="Received" value={money(invoice.receivedMinor)} /> : null}
        {issued ? <TotalRow label="Outstanding" value={money(invoice.outstandingMinor)} /> : null}
      </dl>
    </div>
  );
}

function Payments({ invoice }: { invoice: AdminPlatformInvoiceDetail }) {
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

function CreditNotes({ invoice }: { invoice: AdminPlatformInvoiceDetail }) {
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
 * One of our VAT invoices in the shape it prints: seller and buyer as issued,
 * lines, VAT, totals, payments and credit notes. A draft says so at the top.
 * Printed through the browser; there is no PDF.
 */
export function PlatformInvoice({ invoice }: { invoice: AdminPlatformInvoiceDetail }) {
  const number = invoice.number ?? 'Draft';
  const standing = invoiceStanding(invoice);
  return (
    <article
      aria-label={`Invoice ${number}`}
      className="bg-card shadow-raised grid gap-6 rounded-lg p-4 sm:p-8 print:rounded-none print:p-0 print:shadow-none"
    >
      {invoice.status !== 'issued' ? (
        <p
          role="note"
          className="border-warning/40 bg-warning/8 rounded-md border px-3 py-2 text-[13px] font-medium"
        >
          {invoice.status === 'draft'
            ? 'Draft. Not an invoice until it is issued. The tenant cannot see it.'
            : 'Discarded draft. It was never issued and has no number.'}
        </p>
      ) : null}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <PartyBlock heading="From" party={invoice.seller} />
        <div className="grid gap-0.5 text-right">
          <p className="text-xl font-semibold tracking-tight">VAT invoice</p>
          <p className="tabular text-[13px]">{number}</p>
        </div>
      </header>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PartyBlock heading="To" party={invoice.buyer} />
        {/* An issued invoice from before bank details were printed has none: nothing is shown. */}
        {invoice.status === 'issued' && !invoice.sellerBank ? null : (
          <PayTo bank={invoice.sellerBank} />
        )}
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-4">
        {[
          { label: 'Date', value: invoice.issuedAt ? formatDate(invoice.issuedAt) : SET_ON_ISSUE },
          {
            label: 'Due',
            value: invoice.dueOn
              ? formatIsoDate(invoice.dueOn)
              : invoice.status === 'issued'
                ? 'Not printed on this invoice'
                : SET_ON_ISSUE,
          },
          {
            label: 'Period',
            value: `${formatIsoDate(invoice.periodStart)} to ${formatIsoDate(invoice.periodEnd)}`,
          },
          { label: 'Status', value: standing.label },
        ].map((fact) => (
          <div key={fact.label} className="grid gap-0.5">
            <dt className="text-muted-foreground text-xs">{fact.label}</dt>
            <dd className="tabular break-words">{fact.value}</dd>
          </div>
        ))}
      </dl>
      <InvoiceLines invoice={invoice} />
      <p className="text-muted-foreground text-xs print:hidden">
        {`VAT rate from the ${invoice.vatPackCode} country pack, version ${invoice.vatPackVersion}, as it was when the draft was made.`}
      </p>
      <Payments invoice={invoice} />
      <CreditNotes invoice={invoice} />
    </article>
  );
}
