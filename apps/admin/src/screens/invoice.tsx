import { Button, Crumb, ListSkeleton, Page, PageHeader, Skeleton } from '@aos/ui';
import type { AdminPlatformInvoiceDetail } from '@aos/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Banknote, CircleCheck, FileCheck2, FileMinus2, Printer, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  availableTasks,
  InvoiceTaskDialog,
  IssueWarnings,
  type InvoiceTask,
} from '@/components/invoice-actions';
import { PlatformInvoice } from '@/components/platform-invoice';
import { ErrorState } from '@/components/states';
import { invoiceQuery } from '@/lib/billing-api';
import { invoiceStanding } from '@/lib/billing-labels';
import { formatDateTime } from '@/lib/format';
import { useStaffNames } from '@/lib/staff-names';

const TASK_BUTTONS: Record<InvoiceTask, { label: string; icon: ReactNode; primary: boolean }> = {
  issue: { label: 'Issue invoice', icon: <FileCheck2 aria-hidden="true" />, primary: true },
  discard: { label: 'Discard draft', icon: <Trash2 aria-hidden="true" />, primary: false },
  payment: { label: 'Record payment', icon: <Banknote aria-hidden="true" />, primary: true },
  'mark-paid': { label: 'Mark paid', icon: <CircleCheck aria-hidden="true" />, primary: true },
  'credit-note': { label: 'Credit note', icon: <FileMinus2 aria-hidden="true" />, primary: false },
};

const crumbsFor = (invoice: AdminPlatformInvoiceDetail | undefined) => (
  <>
    <Crumb>
      <Link to="/invoices">Invoices</Link>
    </Crumb>
    {invoice ? (
      <Crumb>
        <Link
          to="/tenants/$organisationId/billing"
          params={{ organisationId: invoice.organisationId }}
        >
          {invoice.organisationName}
        </Link>
      </Crumb>
    ) : null}
    <Crumb current>{invoice ? (invoice.number ?? 'Draft') : 'Invoice'}</Crumb>
  </>
);

/** Who drafted, issued and marked it paid. Our staff only; the tenant never sees these names. */
function History({ invoice }: { invoice: AdminPlatformInvoiceDetail }) {
  const staff = useStaffNames();
  const steps = [
    { label: 'Drafted by', staffId: invoice.draftedByStaffId, at: null },
    { label: 'Issued by', staffId: invoice.issuedByStaffId, at: invoice.issuedAt },
    { label: 'Marked paid by', staffId: invoice.paidByStaffId, at: invoice.paidAt },
  ].filter((step): step is { label: string; staffId: string; at: string | null } =>
    Boolean(step.staffId),
  );
  return (
    <p className="text-faint-foreground mt-4 text-xs print:hidden">
      {steps
        .map(
          (step) =>
            `${step.label} ${staff.nameOf(step.staffId)}${step.at ? `, ${formatDateTime(step.at)} UTC` : ''}`,
        )
        .join(' · ')}
    </p>
  );
}

/**
 * One of our invoices, draft or issued, as it prints, with what finance can
 * do next: issue or discard a draft; record a payment, mark paid or credit an
 * issued one.
 */
export function InvoiceScreen({ invoiceId, canManage }: { invoiceId: string; canManage: boolean }) {
  const invoice = useQuery(invoiceQuery(invoiceId));
  const [task, setTask] = useState<InvoiceTask | null>(null);

  if (invoice.isPending) {
    return (
      <Page crumbs={crumbsFor(undefined)}>
        <div className="mb-8 grid gap-2">
          <Skeleton className="h-7 w-56 max-w-full" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>
        <ListSkeleton rows={6} label="Loading invoice" />
      </Page>
    );
  }
  if (invoice.isError) {
    return (
      <Page crumbs={crumbsFor(undefined)}>
        <ErrorState error={invoice.error} onRetry={() => void invoice.refetch()} />
      </Page>
    );
  }

  const tasks = canManage ? availableTasks(invoice.data) : [];
  const standing = invoiceStanding(invoice.data);
  return (
    <Page crumbs={crumbsFor(invoice.data)}>
      <div className="print:hidden">
        <PageHeader
          title={invoice.data.number ?? 'Draft invoice'}
          description={`${standing.label}, to ${invoice.data.organisationName}. Print it or save it as a PDF from the print dialog.`}
          actions={
            <>
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer aria-hidden="true" />
                Print
              </Button>
              {tasks.map((name) => {
                const button = TASK_BUTTONS[name];
                return (
                  <Button
                    key={name}
                    variant={button.primary ? 'default' : 'secondary'}
                    onClick={() => setTask(name)}
                  >
                    {button.icon}
                    {button.label}
                  </Button>
                );
              })}
            </>
          }
        />
      </div>
      <div className="grid gap-4">
        <IssueWarnings invoice={invoice.data} />
        <PlatformInvoice invoice={invoice.data} />
      </div>
      <History invoice={invoice.data} />
      <InvoiceTaskDialog invoice={invoice.data} task={task} onClose={() => setTask(null)} />
    </Page>
  );
}
