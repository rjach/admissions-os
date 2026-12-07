import { can, type ChecklistItemView, type DocumentVersion, type Role } from '@aos/shared';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@aos/ui';
import { useNavigate } from '@tanstack/react-router';
import {
  CircleHelp,
  ExternalLink,
  FileText,
  History,
  MoreHorizontal,
  RotateCcw,
  SearchCheck,
  Slash,
} from 'lucide-react';
import { RecordRow } from '@/components/record-list';
import { requestItemUploadTicket, studentUploadChecker } from '@/lib/documents-actions';
import { CONFIDENCE_LABELS, ITEM_STATUS_LABELS, ITEM_STATUS_TONES } from '@/lib/document-labels';
import { formatDate } from '@/lib/format';
import { BlockedLink, useOpenDocument } from './open-document';
import { UploadControl } from './upload-control';

export type ItemDialog = 'versions' | 'not_applicable' | 'reopen';

/** "Version 2 · PDF · 3 pages · 6 Dec 2026": the facts of a file, never its content. */
export function describeVersion(version: DocumentVersion): string {
  const parts = [
    version.version === null ? 'Not checked yet' : `Version ${String(version.version)}`,
    version.format ? version.format.toUpperCase() : null,
    version.pages === null
      ? null
      : `${String(version.pages)} ${version.pages === 1 ? 'page' : 'pages'}`,
    formatDate(version.uploadedAt),
  ];
  return parts.filter(Boolean).join(' · ');
}

/** Which pack rules ask for this document, with their source and confidence. */
function WhyAsked({ item }: { item: ChecklistItemView }) {
  if (item.reasons.length === 0) {
    return <span className="text-muted-foreground text-xs">Added by a colleague</span>;
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="link" size="sm" className="h-auto p-0 text-xs">
          <CircleHelp aria-hidden="true" />
          Why it is asked for
        </Button>
      </PopoverTrigger>
      <PopoverContent className="grid max-w-sm gap-3 text-[13px]">
        {item.reasons.map((reason) => (
          <div key={reason.ruleId} className="grid gap-1">
            <p>{reason.reasonEn}</p>
            <p className="text-muted-foreground text-xs">
              {`Sources ${reason.sourceIds.join(', ')}, read ${formatDate(reason.retrievedOn)}. ${CONFIDENCE_LABELS[reason.confidence]}.`}
            </p>
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** The reason the student reads for a returned document, or why an item does not apply. */
function StatusReason({ item }: { item: ChecklistItemView }) {
  if (!item.statusReason) return null;
  const prefix = item.status === 'returned' ? 'Returned: ' : 'Not needed: ';
  return (
    <p className="text-muted-foreground text-[13px] leading-snug">
      <span className="text-foreground font-medium">{prefix}</span>
      {item.statusReason}
    </p>
  );
}

/**
 * One document on a student's checklist: its status, the current file, why
 * it is asked for, and what this person can do with it.
 */
export function ChecklistItemRow({
  studentId,
  item,
  role,
  onDialog,
  onChanged,
}: {
  studentId: string;
  item: ChecklistItemView;
  role: Role;
  onDialog: (dialog: ItemDialog, item: ChecklistItemView) => void;
  onChanged: () => Promise<unknown>;
}) {
  const current = item.currentDocument;
  const canUpload = can(role, 'document.upload') && item.status !== 'not_applicable';
  return (
    <RecordRow className="flex-wrap items-start sm:flex-nowrap">
      <FileText aria-hidden="true" className="text-muted-foreground mt-0.5 size-4 shrink-0" />
      <div className="grid min-w-0 flex-1 gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{item.nameEn}</span>
          <Badge tone={ITEM_STATUS_TONES[item.status]} dot>
            {ITEM_STATUS_LABELS[item.status]}
          </Badge>
          {item.openFindingCount > 0 ? (
            <Badge tone="warning">{`${String(item.openFindingCount)} to look at`}</Badge>
          ) : null}
        </div>
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {item.withTranslation ? <span>With a certified English translation</span> : null}
          {current ? <span className="tabular">{describeVersion(current)}</span> : null}
          {item.reviewer && item.status === 'in_review' ? (
            <span>{`Being reviewed by ${item.reviewer.name}`}</span>
          ) : null}
          <WhyAsked item={item} />
        </div>
        <StatusReason item={item} />
      </div>
      <div className="flex w-full items-start gap-1 pl-7 sm:w-auto sm:pl-0">
        {canUpload ? (
          <UploadControl
            checker={studentUploadChecker(studentId)}
            name={item.nameEn}
            label={current ? 'Upload a new version' : 'Upload'}
            requestTicket={() => requestItemUploadTicket(studentId, item.id)}
            onUploaded={onChanged}
          />
        ) : null}
        <ItemMenu studentId={studentId} item={item} role={role} onDialog={onDialog} />
      </div>
    </RecordRow>
  );
}

function ItemMenu({
  studentId,
  item,
  role,
  onDialog,
}: {
  studentId: string;
  item: ChecklistItemView;
  role: Role;
  onDialog: (dialog: ItemDialog, item: ChecklistItemView) => void;
}) {
  const { openDocument, blockedLink, forgetBlockedLink } = useOpenDocument(studentId);
  const navigate = useNavigate();
  const current = item.currentDocument;
  const canDownload = can(role, 'document.download') && current?.status === 'current';
  const canManage = can(role, 'checklist.manage');
  const canReview = can(role, 'document.review') && current?.status === 'current';
  const canMarkNotApplicable =
    canManage && (item.status === 'missing' || item.status === 'returned');
  const canReopen = canManage && item.status === 'not_applicable';
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="quiet" size="icon" aria-label={`Manage ${item.nameEn}`}>
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canDownload ? (
            <DropdownMenuItem onSelect={() => openDocument(current.id)}>
              <ExternalLink aria-hidden="true" />
              Open the current version
            </DropdownMenuItem>
          ) : null}
          {canReview ? (
            <DropdownMenuItem
              onSelect={() =>
                void navigate({
                  to: '/review/$fileId',
                  params: { fileId: studentId },
                  search: { item: item.id },
                })
              }
            >
              <SearchCheck aria-hidden="true" />
              Review this document
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => onDialog('versions', item)}>
            <History aria-hidden="true" />
            All versions
          </DropdownMenuItem>
          {canMarkNotApplicable ? (
            <DropdownMenuItem onSelect={() => onDialog('not_applicable', item)}>
              <Slash aria-hidden="true" />
              Mark not applicable
            </DropdownMenuItem>
          ) : null}
          {canReopen ? (
            <DropdownMenuItem onSelect={() => onDialog('reopen', item)}>
              <RotateCcw aria-hidden="true" />
              Ask for it again
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {blockedLink ? <BlockedLink url={blockedLink} onUsed={forgetBlockedLink} /> : null}
    </>
  );
}
