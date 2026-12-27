import {
  can,
  type CreateFeeScheduleItemBody,
  type FeeScheduleItem,
  type FeeScheduleStatus,
  type Role,
  type UpdateFeeScheduleItemBody,
} from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FormMessage,
  formatIsoDate,
  Input,
  ListLoading,
  SegmentedControl,
  Switch,
  Textarea,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Globe, MoreHorizontal, PencilLine, Plus } from 'lucide-react';
import { useId, useState, type SubmitEvent } from 'react';
import { CopyButton } from '@/components/copy-button';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { archiveScheduleItem, createScheduleItem, updateScheduleItem } from '@/lib/fees-actions';
import { feeKeys, publicationQueryOptions, scheduleListQueryOptions } from '@/lib/fees-api';
import { feeFailureMessage } from '@/lib/fees-errors';
import { FEE_CURRENCY_CODE, formatBasisPoints, parsePercentToBasisPoints } from '@/lib/fees-labels';
import { formatMoney, minorToDecimalText, parseMoneyToMinor } from '@/lib/money';

const NAME_MAX_LENGTH = 120;
const DESCRIPTION_MAX_LENGTH = 1000;

type Editing = { mode: 'create' } | { mode: 'edit'; item: FeeScheduleItem } | null;

/**
 * The fee schedule: what the consultancy charges for each service, whether
 * VAT applies and its own refund share if a visa is refused. Owner and
 * finance manage it; items are archived, never deleted.
 */
export function SchedulePanel({ role }: { role: Role }) {
  const [status, setStatus] = useState<FeeScheduleStatus>('active');
  const [editing, setEditing] = useState<Editing>(null);
  const [archiving, setArchiving] = useState<FeeScheduleItem | null>(null);
  const [publishing, setPublishing] = useState(false);
  const canManage = can(role, 'fee_schedule.manage');
  const schedule = useInfiniteQuery(scheduleListQueryOptions(status));
  const items = schedule.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl<FeeScheduleStatus>
          aria-label="Show"
          value={status}
          onChange={setStatus}
          size="sm"
          options={[
            { value: 'active', label: 'Active' },
            { value: 'archived', label: 'Archived' },
          ]}
        />
        <div className="flex flex-1 flex-wrap justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => setPublishing(true)}>
            <Globe aria-hidden="true" />
            Copy for your website
          </Button>
          {canManage ? (
            <Button size="sm" onClick={() => setEditing({ mode: 'create' })}>
              <Plus aria-hidden="true" />
              Add fee
            </Button>
          ) : null}
        </div>
      </div>
      {schedule.isPending ? (
        <ListLoading rows={3} label="Loading the fee schedule" />
      ) : schedule.isError ? (
        <ErrorState error={schedule.error} onRetry={() => void schedule.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title={status === 'active' ? 'No fees in the schedule yet' : 'No archived fees'}
          description={
            status === 'active'
              ? 'List what you charge for each service. Invoices are made from this schedule, so every student pays the same for the same service.'
              : 'A fee you stop charging is archived here. Invoices already issued keep their own copy.'
          }
        />
      ) : (
        <>
          <RecordList label="Fee schedule">
            {items.map((item) => (
              <ScheduleRow
                key={item.id}
                item={item}
                canManage={canManage}
                onEdit={() => setEditing({ mode: 'edit', item })}
                onArchive={() => setArchiving(item)}
              />
            ))}
          </RecordList>
          <ShowMore {...schedule} failedText="Could not load more fees. Try again." />
        </>
      )}
      {editing ? (
        <ScheduleItemDialog
          item={editing.mode === 'edit' ? editing.item : null}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {archiving ? <ArchiveDialog item={archiving} onClose={() => setArchiving(null)} /> : null}
      {publishing ? <PublicationDialog onClose={() => setPublishing(false)} /> : null}
    </div>
  );
}

function ScheduleRow({
  item,
  canManage,
  onEdit,
  onArchive,
}: {
  item: FeeScheduleItem;
  canManage: boolean;
  onEdit: () => void;
  onArchive: () => void;
}) {
  return (
    <RecordRow className="flex-wrap sm:flex-nowrap">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium break-words">{item.name}</p>
        {item.description ? (
          <p className="text-muted-foreground text-[13px] break-words">{item.description}</p>
        ) : null}
        <p className="text-muted-foreground text-[13px]">
          {`${item.vatApplies ? 'VAT applies' : 'No VAT'} · Refund if the visa is refused: ${formatBasisPoints(item.refusalRefundBps)}`}
        </p>
      </div>
      <span className="tabular text-[13px]">
        {formatMoney(item.amountMinor, FEE_CURRENCY_CODE)}
      </span>
      {item.status === 'archived' ? <Badge tone="neutral">Archived</Badge> : null}
      {canManage && item.status === 'active' ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="quiet" size="icon" aria-label={`Manage ${item.name}`}>
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onEdit}>
              <PencilLine aria-hidden="true" />
              Edit fee
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onArchive}>
              <Archive aria-hidden="true" />
              Archive fee
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </RecordRow>
  );
}

interface ItemDraft {
  name: string;
  description: string;
  amount: string;
  vatApplies: boolean;
  refundShare: string;
}

interface ItemErrors {
  name?: string;
  description?: string;
  amount?: string;
  refundShare?: string;
}

function draftOf(item: FeeScheduleItem | null): ItemDraft {
  if (!item) return { name: '', description: '', amount: '', vatApplies: true, refundShare: '0' };
  return {
    name: item.name,
    description: item.description ?? '',
    amount: minorToDecimalText(item.amountMinor),
    vatApplies: item.vatApplies,
    refundShare: formatBasisPoints(item.refusalRefundBps).replace('%', ''),
  };
}

function itemErrorsOf(draft: ItemDraft): ItemErrors {
  const errors: ItemErrors = {};
  const name = draft.name.trim();
  if (!name) errors.name = 'Name the fee as students see it.';
  else if (name.length > NAME_MAX_LENGTH) errors.name = 'Keep the name short.';
  if (draft.description.trim().length > DESCRIPTION_MAX_LENGTH) {
    errors.description = 'Keep the description to a paragraph.';
  }
  if (!parseMoneyToMinor(draft.amount).ok) errors.amount = 'Write the amount, such as 25000.';
  if (parsePercentToBasisPoints(draft.refundShare) === null) {
    errors.refundShare = 'Write a percent from 0 to 100, such as 50.';
  }
  return errors;
}

function createBodyOf(draft: ItemDraft): CreateFeeScheduleItemBody | null {
  const amount = parseMoneyToMinor(draft.amount);
  const share = parsePercentToBasisPoints(draft.refundShare);
  if (!amount.ok || share === null) return null;
  const description = draft.description.trim();
  return {
    name: draft.name.trim(),
    ...(description ? { description } : {}),
    amountMinor: amount.minor,
    vatApplies: draft.vatApplies,
    refusalRefundBps: share,
  };
}

/** Only what changed, as the API asks. An emptied description is cleared with null. */
function updateBodyOf(
  item: FeeScheduleItem,
  next: CreateFeeScheduleItemBody,
): UpdateFeeScheduleItemBody {
  const description = next.description ?? null;
  return {
    ...(next.name !== item.name ? { name: next.name } : {}),
    ...(description !== item.description ? { description } : {}),
    ...(next.amountMinor !== item.amountMinor ? { amountMinor: next.amountMinor } : {}),
    ...(next.vatApplies !== item.vatApplies ? { vatApplies: next.vatApplies } : {}),
    ...(next.refusalRefundBps !== item.refusalRefundBps
      ? { refusalRefundBps: next.refusalRefundBps }
      : {}),
  };
}

function ScheduleItemDialog({
  item,
  onClose,
}: {
  item: FeeScheduleItem | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const vatId = useId();
  const [draft, setDraft] = useState<ItemDraft>(() => draftOf(item));
  const [errors, setErrors] = useLiveErrors<ItemErrors>({}, errorsNow, [draft]);
  const save = useMutation({
    mutationFn: (body: CreateFeeScheduleItemBody) => {
      if (!item) return createScheduleItem(body);
      return updateScheduleItem(item.id, updateBodyOf(item, body));
    },
    onSuccess: async () => {
      toast.success(item ? 'Fee updated' : 'Fee added');
      await queryClient.invalidateQueries({ queryKey: feeKeys.schedule() });
      onClose();
    },
  });
  const change = (next: Partial<ItemDraft>) => setDraft((previous) => ({ ...previous, ...next }));

  /** The form's checks on what is on screen now. */
  function errorsNow(): ItemErrors {
    return itemErrorsOf(draft);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    const body = createBodyOf(draft);
    if (Object.keys(next).length > 0 || !body) return;
    if (item && Object.keys(updateBodyOf(item, body)).length === 0) {
      onClose();
      return;
    }
    save.mutate(body);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{item ? `Edit ${item.name}` : 'Add a fee'}</DialogTitle>
            <DialogDescription>
              {item
                ? 'Invoices already issued keep the name and amount they were issued with.'
                : 'Invoices are made from the schedule, so every student pays the same for the same service.'}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Name" error={errors.name}>
              <Input
                placeholder="For example: Application service"
                value={draft.name}
                onChange={(event) => change({ name: event.target.value })}
              />
            </Field>
            <Field label="Description" aside="Optional" error={errors.description}>
              <Textarea
                placeholder="What this fee covers"
                value={draft.description}
                onChange={(event) => change({ description: event.target.value })}
              />
            </Field>
            <Field label="Amount (NPR)" hint="Before VAT." error={errors.amount}>
              <Input
                placeholder={FIELD_EXAMPLES.amount}
                inputMode="decimal"
                autoComplete="off"
                className="tabular"
                value={draft.amount}
                onChange={(event) => change({ amount: event.target.value })}
              />
            </Field>
            <div className="flex items-start gap-3">
              <Switch
                id={vatId}
                checked={draft.vatApplies}
                onCheckedChange={(vatApplies) => change({ vatApplies })}
              />
              <label htmlFor={vatId} className="grid gap-0.5 text-[13px]">
                <span className="font-medium">VAT applies</span>
                <span className="text-muted-foreground">
                  VAT is added only when your organisation has a VAT number in its settings.
                </span>
              </label>
            </div>
            <Field
              label="Refund if the visa is refused (%)"
              hint="Your own refund term: the share of what was paid for this fee that is returned. 0 means none."
              error={errors.refundShare}
            >
              <Input
                placeholder="50"
                inputMode="decimal"
                autoComplete="off"
                className="tabular"
                value={draft.refundShare}
                onChange={(event) => change({ refundShare: event.target.value })}
              />
            </Field>
          </div>
          {save.isError ? (
            <FormMessage>
              {feeFailureMessage(save.error, 'Could not save the fee. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={save.isPending}>
              {save.isPending ? 'Saving' : item ? 'Save fee' : 'Add fee'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ArchiveDialog({ item, onClose }: { item: FeeScheduleItem; onClose: () => void }) {
  const queryClient = useQueryClient();
  const archive = useMutation({
    mutationFn: () => archiveScheduleItem(item.id),
    onSuccess: async () => {
      toast.success('Fee archived');
      await queryClient.invalidateQueries({ queryKey: feeKeys.schedule() });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Archive ${item.name}?`}
      description="It can no longer be added to new invoices and leaves the copy for your website. Invoices already issued keep it."
      confirmLabel="Archive fee"
      pendingLabel="Archiving"
      tone="destructive"
      pending={archive.isPending}
      onConfirm={() => archive.mutate()}
    >
      {archive.isError ? (
        <FormMessage>
          {feeFailureMessage(archive.error, 'Could not archive the fee. Try again.')}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}

/** The active schedule as plain text to paste on the consultancy's own website. We publish nothing. */
function PublicationDialog({ onClose }: { onClose: () => void }) {
  const publication = useQuery(publicationQueryOptions);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Copy for your website</DialogTitle>
          <DialogDescription>
            Your active fees as plain text. Paste it on your own website and read it through before
            you publish.
          </DialogDescription>
        </DialogHeader>
        {publication.isPending ? (
          <ListLoading rows={3} label="Preparing the text" />
        ) : publication.isError ? (
          <ErrorState error={publication.error} onRetry={() => void publication.refetch()} />
        ) : publication.data.itemCount === 0 ? (
          <NoRecordsState
            title="Nothing to publish yet"
            description="Add fees to the schedule first. Only active fees are copied."
          />
        ) : (
          <div className="grid gap-3">
            <pre className="bg-muted relative max-h-80 overflow-auto rounded-md p-3 text-[13px] whitespace-pre-wrap">
              {publication.data.text}
            </pre>
            <p className="text-muted-foreground text-xs">
              {`Prepared ${formatIsoDate(publication.data.generatedOn)} from ${String(publication.data.itemCount)} active fees.`}
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {publication.data && publication.data.itemCount > 0 ? (
            <CopyButton value={publication.data.text} label="Copy text" />
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
