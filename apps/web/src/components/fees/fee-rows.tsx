import {
  can,
  type Action,
  type InvoiceListItem,
  type ReceiptListItem,
  type Refund,
  type Role,
} from '@aos/shared';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  formatIsoDate,
} from '@aos/ui';
import { Link } from '@tanstack/react-router';
import { Ban, Check, HandCoins, MoreHorizontal, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { RecordRow } from '@/components/record-list';
import {
  FEE_CURRENCY_CODE,
  INVOICE_STATUS_LABELS,
  INVOICE_STATUS_TONES,
  PAYMENT_CHANNEL_LABELS,
  REFUND_REASON_LABELS,
  REFUND_STATUS_LABELS,
  REFUND_STATUS_TONES,
} from '@/lib/fees-labels';
import { formatDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { RecordPaymentDialog } from './record-payment-dialog';
import {
  DecideRefundDialog,
  RecordRefundPaymentDialog,
  type RefundDecision,
} from './refund-dialogs';
import { VoidDialog } from './void-dialog';

const LINK_CLASS = 'text-primary-ink font-medium hover:underline';

/** A row with no role is read-only: the student record's tab shows fees without their actions. */
function allowed(role: Role | null, action: Action): boolean {
  return role !== null && can(role, action);
}

function money(minor: number): string {
  return formatMoney(minor, FEE_CURRENCY_CODE);
}

/** The ⋯ menu of one row, named after the record. Nothing when the person can do nothing. */
function RowMenu({ name, children }: { name: string; children: ReactNode[] }) {
  const items = children.filter(Boolean);
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="icon" aria-label={`Manage ${name}`}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{items}</DropdownMenuContent>
    </DropdownMenu>
  );
}

function StudentLink({ student }: { student: { id: string; fullName: string } }) {
  return (
    <Link
      to="/fees/students/$studentId"
      params={{ studentId: student.id }}
      className="hover:underline"
    >
      {student.fullName}
    </Link>
  );
}

/** One invoice: number, student, total, what is outstanding and its state, with its actions. */
export function InvoiceRow({
  invoice,
  role,
  showStudent,
}: {
  invoice: InvoiceListItem;
  role: Role | null;
  showStudent: boolean;
}) {
  const [dialog, setDialog] = useState<'pay' | 'void' | null>(null);
  const open = invoice.paymentStatus !== 'void';
  const canPay = allowed(role, 'receipt.record') && open && invoice.outstandingMinor > 0;
  const canVoid = allowed(role, 'invoice.void') && open && invoice.receivedMinor === 0;
  return (
    <RecordRow className="flex-wrap sm:flex-nowrap">
      <div className="min-w-0 flex-1">
        <Link
          to="/fees/invoices/$invoiceId"
          params={{ invoiceId: invoice.id }}
          className={`${LINK_CLASS} tabular text-sm`}
        >
          {invoice.number}
        </Link>
        <p className="text-muted-foreground truncate text-[13px]">
          {showStudent ? <StudentLink student={invoice.student} /> : null}
          {showStudent ? ' · ' : null}
          <span className="tabular">{formatDate(invoice.issuedAt)}</span>
        </p>
      </div>
      <div className="tabular grid text-right text-[13px]">
        <span>{money(invoice.totalMinor)}</span>
        {open && invoice.outstandingMinor > 0 ? (
          <span className="text-muted-foreground">{`${money(invoice.outstandingMinor)} outstanding`}</span>
        ) : null}
      </div>
      <Badge tone={INVOICE_STATUS_TONES[invoice.paymentStatus]} dot>
        {INVOICE_STATUS_LABELS[invoice.paymentStatus]}
      </Badge>
      <RowMenu name={invoice.number}>
        {[
          canPay ? (
            <DropdownMenuItem key="pay" onSelect={() => setDialog('pay')}>
              <HandCoins aria-hidden="true" />
              Record payment
            </DropdownMenuItem>
          ) : null,
          canVoid ? (
            <DropdownMenuItem key="void" onSelect={() => setDialog('void')}>
              <Ban aria-hidden="true" />
              Void invoice
            </DropdownMenuItem>
          ) : null,
        ]}
      </RowMenu>
      {dialog === 'pay' ? (
        <RecordPaymentDialog invoice={invoice} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'void' ? (
        <VoidDialog
          target={{
            kind: 'invoice',
            id: invoice.id,
            number: invoice.number,
            studentId: invoice.student.id,
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </RecordRow>
  );
}

/** One receipt: number, invoice, paid date and channel, amount, with the void action. */
export function ReceiptRow({
  receipt,
  role,
  showStudent,
}: {
  receipt: ReceiptListItem;
  role: Role | null;
  showStudent: boolean;
}) {
  const [voiding, setVoiding] = useState(false);
  const isVoid = receipt.state === 'void';
  return (
    <RecordRow className="flex-wrap sm:flex-nowrap">
      <div className="min-w-0 flex-1">
        <Link
          to="/fees/receipts/$receiptId"
          params={{ receiptId: receipt.id }}
          className={`${LINK_CLASS} tabular text-sm`}
        >
          {receipt.number}
        </Link>
        <p className="text-muted-foreground truncate text-[13px]">
          {showStudent ? <StudentLink student={receipt.student} /> : null}
          {showStudent ? ' · ' : null}
          <span className="tabular">
            {`${receipt.invoiceNumber} · ${formatIsoDate(receipt.paidOn)} · ${PAYMENT_CHANNEL_LABELS[receipt.channel]}`}
          </span>
        </p>
      </div>
      <span className="tabular text-[13px]">{money(receipt.amountMinor)}</span>
      {isVoid ? (
        <Badge tone="neutral" dot>
          Void
        </Badge>
      ) : null}
      <RowMenu name={receipt.number}>
        {[
          allowed(role, 'receipt.void') && !isVoid ? (
            <DropdownMenuItem key="void" onSelect={() => setVoiding(true)}>
              <Ban aria-hidden="true" />
              Void receipt
            </DropdownMenuItem>
          ) : null,
        ]}
      </RowMenu>
      {voiding ? (
        <VoidDialog
          target={{
            kind: 'receipt',
            id: receipt.id,
            number: receipt.number,
            studentId: receipt.student.id,
            invoiceId: receipt.invoiceId,
          }}
          onClose={() => setVoiding(false)}
        />
      ) : null}
    </RecordRow>
  );
}

type RefundDialog = RefundDecision | 'pay';

/**
 * One refund with the moves this person may make now. The API lists them
 * in `nextStatuses` from the refund state machine; the matrix check is the
 * same rule, kept so a button never shows for a role the matrix refuses.
 */
export function RefundRow({
  refund,
  role,
  showStudent,
}: {
  refund: Refund;
  role: Role | null;
  showStudent: boolean;
}) {
  const [dialog, setDialog] = useState<RefundDialog | null>(null);
  const may = (status: Refund['status']) => refund.nextStatuses.includes(status);
  const canDecide = allowed(role, 'refund.decide');
  const canPay = allowed(role, 'refund.record_payment') && may('paid');
  const requested = `${formatDate(refund.requestedAt)}, ${refund.requestedBy?.name ?? 'a former colleague'}`;
  return (
    <RecordRow className="flex-wrap sm:flex-nowrap">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {showStudent ? (
            <StudentLink student={refund.student} />
          ) : (
            REFUND_REASON_LABELS[refund.reasonCategory]
          )}
        </p>
        <p className="text-muted-foreground truncate text-[13px]">
          {showStudent ? `${REFUND_REASON_LABELS[refund.reasonCategory]} · ` : null}
          {refund.invoiceNumber ? `${refund.invoiceNumber} · ` : null}
          <span className="tabular">{`Requested ${requested}`}</span>
        </p>
        {refund.note ? (
          <p className="text-muted-foreground text-[13px] break-words">{refund.note}</p>
        ) : null}
        {refund.decisionNote ? (
          <p className="text-muted-foreground text-[13px] break-words">{`Decision note: ${refund.decisionNote}`}</p>
        ) : null}
      </div>
      <span className="tabular text-[13px]">{money(refund.amountMinor)}</span>
      <Badge tone={REFUND_STATUS_TONES[refund.status]} dot>
        {REFUND_STATUS_LABELS[refund.status]}
      </Badge>
      <RowMenu name={`the refund of ${money(refund.amountMinor)}`}>
        {[
          canDecide && may('approved') ? (
            <DropdownMenuItem key="approve" onSelect={() => setDialog('approved')}>
              <Check aria-hidden="true" />
              Approve refund
            </DropdownMenuItem>
          ) : null,
          canDecide && may('declined') ? (
            <DropdownMenuItem key="decline" onSelect={() => setDialog('declined')}>
              <X aria-hidden="true" />
              Decline refund
            </DropdownMenuItem>
          ) : null,
          canPay ? (
            <DropdownMenuItem key="pay" onSelect={() => setDialog('pay')}>
              <HandCoins aria-hidden="true" />
              Record refund payment
            </DropdownMenuItem>
          ) : null,
        ]}
      </RowMenu>
      {dialog === 'approved' || dialog === 'declined' ? (
        <DecideRefundDialog refund={refund} decision={dialog} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'pay' ? (
        <RecordRefundPaymentDialog refund={refund} onClose={() => setDialog(null)} />
      ) : null}
    </RecordRow>
  );
}
