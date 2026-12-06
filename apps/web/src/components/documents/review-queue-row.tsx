import type { ReviewQueueFile } from '@aos/shared';
import { Badge } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import { RecordRow } from '@/components/record-list';
import { FILE_REVIEW_STATE_LABELS, FILE_REVIEW_STATE_TONES } from '@/lib/document-labels';
import { formatDate } from '@/lib/format';

/** "3 to review · 2 missing · 1 returned": only the counts that are not zero. */
export function describeCounts(counts: ReviewQueueFile['counts']): string {
  const parts = [
    counts.awaitingReview > 0 ? `${String(counts.awaitingReview)} to review` : null,
    counts.missing > 0 ? `${String(counts.missing)} missing` : null,
    counts.returned > 0 ? `${String(counts.returned)} returned` : null,
    counts.approved > 0 ? `${String(counts.approved)} approved` : null,
  ];
  return parts.filter(Boolean).join(' · ') || 'No documents';
}

/** One student's file in the review queue: whose, what waits, since when, and who reviews it. */
export function ReviewQueueRow({
  file,
  branchName,
}: {
  file: ReviewQueueFile;
  branchName: string;
}) {
  const details = [
    file.documentationOfficer
      ? `Officer: ${file.documentationOfficer.name}`
      : 'No officer assigned',
    branchName,
    `Waiting since ${formatDate(file.since)}`,
  ];
  return (
    <RecordRow className="flex-wrap sm:flex-nowrap">
      <div className="min-w-0 flex-1">
        <Link
          to="/review/$fileId"
          params={{ fileId: file.studentId }}
          className="block truncate text-sm font-medium hover:underline"
        >
          {file.fullName}
        </Link>
        <p className="text-muted-foreground tabular text-[13px]">{describeCounts(file.counts)}</p>
        <p className="text-muted-foreground truncate text-xs">{details.join(' · ')}</p>
      </div>
      <Badge tone={FILE_REVIEW_STATE_TONES[file.state]} dot>
        {FILE_REVIEW_STATE_LABELS[file.state]}
      </Badge>
    </RecordRow>
  );
}
