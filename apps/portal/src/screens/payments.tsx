import type { InvoicePaymentStatus, PortalInvoice, PortalReceipt } from '@aos/shared';
import { Badge } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Landmark } from 'lucide-react';
import { PortalPage, PortalSection } from '@/components/portal-page';
import { NoRecordsState } from '@/components/states';
import { t } from '@/i18n/t';
import { formatDate, formatMoney } from '@/lib/format';
import { meQuery } from '@/lib/me-query';
import { paymentsQuery } from '@/lib/portal-api';

const INVOICE_TONES: Record<InvoicePaymentStatus, 'neutral' | 'warning' | 'success'> = {
  unpaid: 'warning',
  part_paid: 'warning',
  paid: 'success',
  void: 'neutral',
};

const EMPTY_CLASS = 'py-8';

/**
 * `/payments`: how to pay the consultancy, the invoices and receipts, and the
 * consultancy's fees. Money is paid to the consultancy's bank, never here.
 */
export function PaymentsScreen() {
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: payments } = useSuspenseQuery(paymentsQuery);
  const money = (minor: number) => formatMoney(minor, payments.currency);

  return (
    <PortalPage title={t('payments.title')} description={t('payments.description')}>
      <p className="bg-primary-soft text-primary-ink flex items-start gap-2 rounded-md px-3 py-2.5 text-[13px] leading-snug">
        <Landmark aria-hidden="true" className="mt-px size-4 shrink-0" />
        {t('payments.bankNote', { organisation: me.organisationName })}
      </p>

      <PortalSection title={t('payments.instructions')}>
        <p className="p-4 text-sm leading-relaxed break-words whitespace-pre-wrap">
          {payments.paymentInstructions ?? t('payments.instructions.none')}
        </p>
      </PortalSection>

      <PortalSection title={t('payments.invoices')} card={payments.invoices.length > 0}>
        {payments.invoices.length === 0 ? (
          <NoRecordsState
            className={EMPTY_CLASS}
            title={t('payments.invoices.empty.title')}
            description={t('payments.invoices.empty.description')}
          />
        ) : (
          <ul className="divide-y">
            {payments.invoices.map((invoice) => (
              <InvoiceRow key={invoice.id} invoice={invoice} money={money} />
            ))}
          </ul>
        )}
      </PortalSection>

      <PortalSection title={t('payments.receipts')} card={payments.receipts.length > 0}>
        {payments.receipts.length === 0 ? (
          <NoRecordsState
            className={EMPTY_CLASS}
            title={t('payments.receipts.empty.title')}
            description={t('payments.receipts.empty.description')}
          />
        ) : (
          <ul className="divide-y">
            {payments.receipts.map((receipt) => (
              <ReceiptRow key={receipt.id} receipt={receipt} money={money} />
            ))}
          </ul>
        )}
      </PortalSection>

      <PortalSection
        title={t('payments.schedule')}
        description={t('payments.schedule.description')}
        card={payments.schedule.length > 0}
      >
        {payments.schedule.length === 0 ? (
          <NoRecordsState
            className={EMPTY_CLASS}
            title={t('payments.schedule.empty.title')}
            description={t('payments.schedule.empty.description')}
          />
        ) : (
          <ul className="divide-y">
            {payments.schedule.map((fee) => (
              <li key={fee.id} className="grid gap-1 px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium">{fee.name}</p>
                  <p className="tabular text-sm">{money(fee.amountMinor)}</p>
                </div>
                {fee.description ? (
                  <p className="text-muted-foreground text-[13px]">{fee.description}</p>
                ) : null}
                {fee.vatApplies ? (
                  <p className="text-muted-foreground text-xs">{t('payments.schedule.vat')}</p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </PortalSection>

      {payments.truncated ? (
        <p className="text-muted-foreground text-[13px]">{t('payments.truncated')}</p>
      ) : null}
    </PortalPage>
  );
}

function InvoiceRow({
  invoice,
  money,
}: {
  invoice: PortalInvoice;
  money: (minor: number) => string;
}) {
  const totals = [
    [t('payments.invoice.vat'), invoice.vatMinor],
    [t('payments.invoice.total'), invoice.totalMinor],
    [t('payments.invoice.received'), invoice.receivedMinor],
    [t('payments.invoice.outstanding'), invoice.outstandingMinor],
  ] as const;
  return (
    <li className="grid gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {t('payments.invoice.number', { number: invoice.number })}
        </p>
        <Badge tone={INVOICE_TONES[invoice.paymentStatus]} dot>
          {t(`payments.invoiceStatus.${invoice.paymentStatus}`)}
        </Badge>
      </div>
      <p className="text-muted-foreground text-xs">
        {t('payments.invoice.issued', { date: formatDate(invoice.issuedAt) })}
      </p>
      <ul className="grid gap-1 text-[13px]">
        {invoice.lines.map((line, index) => (
          <li key={`${line.name}-${String(index)}`} className="flex justify-between gap-3">
            <span className="min-w-0 break-words">{line.name}</span>
            <span className="tabular shrink-0">{money(line.amountMinor)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid gap-1 border-t pt-2 text-[13px]">
        {totals.map(([label, minor]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular font-medium">{money(minor)}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

function ReceiptRow({
  receipt,
  money,
}: {
  receipt: PortalReceipt;
  money: (minor: number) => string;
}) {
  return (
    <li className="grid gap-1 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {t('payments.receipt.number', { number: receipt.number })}
        </p>
        <p className="tabular text-sm">{money(receipt.amountMinor)}</p>
      </div>
      <p className="text-muted-foreground text-xs">
        {t('payments.receipt.detail', {
          date: formatDate(receipt.paidOn),
          invoice: receipt.invoiceNumber,
        })}
        {' · '}
        {t(`payments.channel.${receipt.channel}`)}
      </p>
      <p className="text-muted-foreground text-xs break-words">
        {t('payments.receipt.reference', { reference: receipt.reference })}
      </p>
      {receipt.state === 'void' ? (
        <Badge className="justify-self-start">{t('payments.receipt.void')}</Badge>
      ) : null}
    </li>
  );
}
