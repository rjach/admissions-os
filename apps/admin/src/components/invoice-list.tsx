import { Badge, formatIsoDate } from '@aos/ui';
import type { AdminPlatformInvoiceSummary } from '@aos/shared';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { invoiceStanding } from '@/lib/billing-labels';
import { formatDate, formatMoney } from '@/lib/format';

/**
 * Our invoices as one raised list: number (or "Draft"), organisation when the
 * list spans tenants, total, standing and issued date. Each row opens the invoice.
 */
export function InvoiceList({
  invoices,
  showOrganisation,
}: {
  invoices: readonly AdminPlatformInvoiceSummary[];
  showOrganisation: boolean;
}) {
  return (
    <ul className="bg-card shadow-raised divide-y overflow-hidden rounded-lg">
      {invoices.map((invoice) => {
        const standing = invoiceStanding(invoice);
        return (
          <li key={invoice.id}>
            <Link
              to="/invoices/$invoiceId"
              params={{ invoiceId: invoice.id }}
              className="group hover:bg-accent/60 focus-visible:bg-accent flex items-center gap-3 px-4 py-3 outline-none"
            >
              <div className="min-w-0 flex-1">
                <p className="tabular truncate text-sm font-medium">
                  {invoice.number ?? 'Draft invoice'}
                </p>
                <p className="text-muted-foreground tabular mt-0.5 truncate text-[13px]">
                  {showOrganisation ? `${invoice.organisationName} · ` : ''}
                  {invoice.issuedAt
                    ? `Issued ${formatDate(invoice.issuedAt)}`
                    : `Period ${formatIsoDate(invoice.periodStart)} to ${formatIsoDate(invoice.periodEnd)}`}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                <span className="tabular text-[13px] font-medium">
                  {formatMoney(invoice.totalMinor, invoice.currency)}
                </span>
                <Badge tone={standing.tone} dot>
                  {standing.label}
                </Badge>
              </div>
              <ChevronRight
                aria-hidden="true"
                className="text-faint-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
