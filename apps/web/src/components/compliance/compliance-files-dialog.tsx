import { type ComplianceDocumentPurpose } from '@aos/shared';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  ListSkeleton,
} from '@aos/ui';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { BlockedLink, useOpenFile } from '@/components/documents/open-document';
import { UploadControl } from '@/components/documents/upload-control';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import {
  complianceUploadChecker,
  createComplianceDownloadLink,
  requestComplianceUploadTicket,
} from '@/lib/compliance-actions';
import { complianceDocumentsQueryOptions, complianceKeys } from '@/lib/compliance-api';
import { DOCUMENT_PURPOSE_LABELS } from '@/lib/compliance-labels';
import { formatDateTime } from '@/lib/format';

const KILOBYTE = 1024;

type FileStatus = 'pending_check' | 'rejected' | 'current' | 'superseded';

const FILE_STATUS: Record<
  FileStatus,
  { label: string; tone: 'neutral' | 'warning' | 'success' | 'danger' }
> = {
  pending_check: { label: 'Being checked', tone: 'warning' },
  rejected: { label: 'Refused by the check', tone: 'danger' },
  current: { label: 'Current', tone: 'success' },
  superseded: { label: 'Older version', tone: 'neutral' },
};

/** What the files belong to, in words the person recognises. */
export interface FileSubject {
  purpose: ComplianceDocumentPurpose;
  subjectId: string;
  /** Such as "Licence of Synthetic Town Office". */
  title: string;
}

function sizeOf(bytes: number | null): string | null {
  if (bytes === null) return null;
  return `${String(Math.max(1, Math.round(bytes / KILOBYTE)))} KB`;
}

/**
 * The files kept for a licence, deposit, office premises or qualification.
 * Uploads go through the same pipeline as student documents: quarantine, the
 * upload check, authenticated storage. A file opens through a link that
 * expires within minutes, and each link is audited.
 */
export function ComplianceFilesDialog({
  subject,
  canUpload,
  onClose,
}: {
  subject: FileSubject;
  canUpload: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const files = useInfiniteQuery(
    complianceDocumentsQueryOptions(subject.purpose, subject.subjectId),
  );
  const { openDocument, isOpening, blockedLink, forgetBlockedLink } = useOpenFile(
    createComplianceDownloadLink,
  );
  const items = files.data?.pages.flatMap((page) => page.items) ?? [];
  const name = DOCUMENT_PURPOSE_LABELS[subject.purpose];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{subject.title}</DialogTitle>
          <DialogDescription>
            Each file is checked for type, size and viruses before it can be opened. Opening one
            creates a link that works for a few minutes, and the opening is recorded.
          </DialogDescription>
        </DialogHeader>
        {canUpload ? (
          <UploadControl
            checker={complianceUploadChecker}
            name={name}
            label={items.some((file) => file.status === 'current') ? 'Upload a new file' : 'Upload'}
            requestTicket={() =>
              requestComplianceUploadTicket({
                purpose: subject.purpose,
                subjectId: subject.subjectId,
              })
            }
            onUploaded={() =>
              queryClient.invalidateQueries({
                queryKey: complianceKeys.documents(subject.purpose, subject.subjectId),
              })
            }
          />
        ) : null}
        {blockedLink ? <BlockedLink url={blockedLink} onUsed={forgetBlockedLink} /> : null}
        {files.isPending ? (
          <ListSkeleton rows={2} label="Loading files" />
        ) : files.isError ? (
          <ErrorState error={files.error} onRetry={() => void files.refetch()} />
        ) : items.length === 0 ? (
          <NoRecordsState
            title="No files yet"
            description={
              canUpload
                ? 'Upload a scan or photo of the paper. PDF, JPEG, PNG or HEIC.'
                : 'Files the owner uploads appear here.'
            }
          />
        ) : (
          <>
            <RecordList label="Files">
              {items.map((file) => (
                <RecordRow key={file.id} className="flex-wrap">
                  <div className="grid min-w-0 flex-1 gap-0.5">
                    <span className="text-[13px] font-medium">
                      {[file.format?.toUpperCase(), sizeOf(file.bytes)]
                        .filter(Boolean)
                        .join(', ') || name}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {file.uploadedBy
                        ? `Uploaded ${formatDateTime(file.createdAt)} by ${file.uploadedBy.name}`
                        : `Uploaded ${formatDateTime(file.createdAt)}`}
                    </span>
                  </div>
                  <Badge tone={FILE_STATUS[file.status].tone}>
                    {FILE_STATUS[file.status].label}
                  </Badge>
                  {file.status === 'current' || file.status === 'superseded' ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      pending={isOpening}
                      onClick={() => openDocument(file.id)}
                    >
                      <ExternalLink aria-hidden="true" />
                      Open
                    </Button>
                  ) : null}
                </RecordRow>
              ))}
            </RecordList>
            <ShowMore {...files} failedText="Could not load more files. Try again." />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
