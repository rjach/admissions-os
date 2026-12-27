import { can, type ChecklistItemView, type DocumentVersion, type Role } from '@aos/shared';
import {
  Badge,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  ListLoading,
} from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { itemVersionsQueryOptions } from '@/lib/documents-api';
import { REJECTION_REASON_LABELS } from '@/lib/document-labels';
import { formatDateTime } from '@/lib/format';
import { describeVersion } from './checklist-item-row';
import { OpenDocumentButton } from './open-document';

const FILE_STATUS: Record<
  DocumentVersion['status'],
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'primary' }
> = {
  current: { label: 'Current', tone: 'success' },
  superseded: { label: 'Replaced', tone: 'neutral' },
  pending_check: { label: 'Check not finished', tone: 'primary' },
  rejected: { label: 'Refused by the upload check', tone: 'warning' },
};

function uploaderOf(version: DocumentVersion): string {
  if (version.uploadedBy.kind === 'student') return 'Uploaded by the student';
  return version.uploadedBy.member
    ? `Uploaded by ${version.uploadedBy.member.name}`
    : 'Uploaded by a former colleague';
}

function decisionOf(version: DocumentVersion): string | null {
  if (!version.decision) return null;
  const who = version.decidedBy?.name ?? 'a former colleague';
  const when = version.decidedAt ? formatDateTime(version.decidedAt) : '';
  return version.decision === 'approved'
    ? `Approved by ${who}, ${when}`
    : `Returned by ${who}, ${when}`;
}

function VersionRow({
  studentId,
  version,
  canOpen,
}: {
  studentId: string;
  version: DocumentVersion;
  canOpen: boolean;
}) {
  const status = FILE_STATUS[version.status];
  const decision = decisionOf(version);
  // Only a file that passed its check was released from quarantine and can be opened.
  const released = version.status === 'current' || version.status === 'superseded';
  return (
    <RecordRow className="flex-wrap items-start">
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular font-medium">{describeVersion(version)}</span>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        <p className="text-muted-foreground text-xs">{uploaderOf(version)}</p>
        {version.rejectionReason ? (
          <p className="text-muted-foreground text-xs">
            {REJECTION_REASON_LABELS[version.rejectionReason]}
          </p>
        ) : null}
        {decision ? <p className="text-muted-foreground text-xs">{decision}</p> : null}
        {version.decisionReason ? <p className="text-[13px]">{version.decisionReason}</p> : null}
      </div>
      {canOpen && released ? (
        <OpenDocumentButton studentId={studentId} documentId={version.id} />
      ) : null}
    </RecordRow>
  );
}

function VersionList({
  studentId,
  itemId,
  role,
}: {
  studentId: string;
  itemId: string;
  role: Role;
}) {
  const versions = useInfiniteQuery(itemVersionsQueryOptions(studentId, itemId));
  if (versions.isPending) return <ListLoading rows={2} label="Loading the versions" />;
  if (versions.isError) {
    return <ErrorState error={versions.error} onRetry={() => void versions.refetch()} />;
  }
  const items = versions.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <NoRecordsState
        title="No files yet"
        description="Every file uploaded for this document appears here, including replaced ones. Nothing is overwritten."
      />
    );
  }
  return (
    <>
      <RecordList label="Versions">
        {items.map((version) => (
          <VersionRow
            key={version.id}
            studentId={studentId}
            version={version}
            canOpen={can(role, 'document.download')}
          />
        ))}
      </RecordList>
      <ShowMore {...versions} failedText="Could not load more versions. Try again." />
    </>
  );
}

/** Every file uploaded for one checklist item, newest first. Replaced files are kept, never overwritten. */
export function VersionsDialog({
  studentId,
  item,
  role,
  onClose,
}: {
  studentId: string;
  item: ChecklistItemView;
  role: Role;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{`${item.nameEn}: all versions`}</DialogTitle>
          <DialogDescription>
            Each upload, its check and the review decision. Opening a file is recorded.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="block">
          <VersionList studentId={studentId} itemId={item.id} role={role} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
