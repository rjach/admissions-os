import { can, type ChecklistItemView, type DocumentVersion, type Role } from '@aos/shared';
import { Badge, Button, EmptyState, FormMessage, Section, toast } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { Check, Eye, Undo2 } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { NoRecordsIllustration } from '@/illustrations';
import {
  approveDocument,
  createDownloadLink,
  returnDocument,
  startDocumentReview,
} from '@/lib/documents-actions';
import { documentFailureMessage } from '@/lib/document-errors';
import { ITEM_STATUS_LABELS, ITEM_STATUS_TONES } from '@/lib/document-labels';
import { describeVersion } from './checklist-item-row';
import { AiRegionSkeleton } from './ai-parts';
import { BlockedLink, useOpenDocument } from './open-document';
import { ReasonDialog } from './reason-dialog';

// What AI read and the findings load on first use, so the review screen's own chunk stays small
// and a failure in them never blocks the review (ai-guardrails.md, "Failure behaviour").
const DocumentReading = lazy(() => import('./document-reading'));
const FindingsPanel = lazy(() => import('./findings-panel'));

/** Formats a browser shows inline. Others (PDF, HEIC) open in a new tab instead. */
const INLINE_IMAGE_FORMATS = new Set(['jpg', 'jpeg', 'png']);

function canBeShownInline(version: DocumentVersion): boolean {
  return INLINE_IMAGE_FORMATS.has((version.format ?? '').toLowerCase());
}

/**
 * Marks the document as opened by this reviewer when it is first looked at,
 * so colleagues see who has it. A failure here never blocks the review.
 */
function useMarkOpened(
  studentId: string,
  item: ChecklistItemView,
  role: Role,
  onChanged: () => Promise<unknown>,
) {
  const mark = useMutation({
    mutationFn: (documentId: string) => startDocumentReview(studentId, documentId),
    onSuccess: onChanged,
  });
  return (documentId: string) => {
    if (item.status === 'uploaded' && can(role, 'document.review')) mark.mutate(documentId);
  };
}

/**
 * The document itself. Nothing is fetched until the reviewer asks: each link
 * is audited and expires within minutes. An image is shown here, unaltered;
 * a PDF opens in a new tab.
 */
function DocumentPreview({
  studentId,
  item,
  version,
  role,
  onChanged,
}: {
  studentId: string;
  item: ChecklistItemView;
  version: DocumentVersion;
  role: Role;
  onChanged: () => Promise<unknown>;
}) {
  const markOpened = useMarkOpened(studentId, item, role, onChanged);
  const { openDocument, isOpening, blockedLink, forgetBlockedLink } = useOpenDocument(studentId);
  const [imageFailed, setImageFailed] = useState(false);
  const show = useMutation({
    mutationFn: () => createDownloadLink(studentId, version.id),
    onSuccess: () => markOpened(version.id),
  });
  const inline = canBeShownInline(version);

  return (
    <div className="bg-card shadow-raised grid gap-3 rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground tabular text-[13px]">{describeVersion(version)}</p>
        {can(role, 'document.download') ? (
          <div className="flex flex-wrap items-center gap-2">
            {inline && !show.data ? (
              <Button size="sm" pending={show.isPending} onClick={() => show.mutate()}>
                <Eye aria-hidden="true" />
                {show.isPending ? 'Loading' : 'Show the document'}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              pending={isOpening}
              onClick={() => {
                openDocument(version.id);
                markOpened(version.id);
              }}
            >
              {isOpening ? 'Opening' : 'Open in a new tab'}
            </Button>
          </div>
        ) : null}
      </div>
      {blockedLink ? <BlockedLink url={blockedLink} onUsed={forgetBlockedLink} /> : null}
      {show.isError ? (
        <FormMessage>
          {documentFailureMessage(show.error, 'Could not load the document. Try again.')}
        </FormMessage>
      ) : null}
      {show.data && !imageFailed ? (
        // A fixed frame, so the page does not move when the image arrives. The
        // image is shown as stored: never cropped, re-encoded or transformed.
        <div className="bg-muted flex h-[60vh] items-center justify-center overflow-hidden rounded-md">
          <img
            src={show.data.url}
            alt={`The uploaded ${item.nameEn}`}
            className="h-full w-full object-contain"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
          />
        </div>
      ) : null}
      {imageFailed ? (
        <FormMessage>The image could not be shown here. Open it in a new tab instead.</FormMessage>
      ) : null}
      {!inline ? (
        <p className="text-muted-foreground text-[13px]">
          This file opens in a new tab. The link works for a few minutes and is never stored.
        </p>
      ) : null}
    </div>
  );
}

/** Approve or return the current version. Returning asks for the reason the student reads. */
function Decision({
  studentId,
  item,
  version,
  onChanged,
}: {
  studentId: string;
  item: ChecklistItemView;
  version: DocumentVersion;
  onChanged: () => Promise<unknown>;
}) {
  const [returning, setReturning] = useState(false);
  const approve = useMutation({
    mutationFn: () => approveDocument(studentId, version.id),
    onSuccess: async () => {
      toast.success(`${item.nameEn} approved`);
      await onChanged();
    },
  });
  const sendBack = useMutation({
    mutationFn: (reason: string) => returnDocument(studentId, version.id, reason),
    onSuccess: async () => {
      toast.success(`${item.nameEn} returned`);
      await onChanged();
      setReturning(false);
    },
  });
  const waiting = item.status === 'uploaded' || item.status === 'in_review';
  const canReturn = waiting || item.status === 'approved';
  if (!waiting && !canReturn) return null;

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {waiting ? (
          <Button pending={approve.isPending} onClick={() => approve.mutate()}>
            <Check aria-hidden="true" />
            {approve.isPending ? 'Approving' : 'Approve document'}
          </Button>
        ) : null}
        <Button variant="secondary" onClick={() => setReturning(true)} disabled={approve.isPending}>
          <Undo2 aria-hidden="true" />
          Return with a reason
        </Button>
      </div>
      {approve.isError ? (
        <FormMessage>
          {documentFailureMessage(approve.error, 'Could not approve the document. Try again.')}
        </FormMessage>
      ) : null}
      <ReasonDialog
        open={returning}
        onOpenChange={(open) => {
          if (!open) {
            sendBack.reset();
            setReturning(false);
          }
        }}
        title={`Return ${item.nameEn}?`}
        description="The student sees your reason and is asked for a new file. If the file was approved, the approval is withdrawn."
        label="Reason the student reads"
        placeholder="What is wrong, and what to send instead"
        hint="Say what is missing or what differs, and what to send instead. For example: the last page is cut off; please scan all pages."
        confirmLabel="Return document"
        pendingLabel="Returning"
        pending={sendBack.isPending}
        failure={
          sendBack.isError
            ? documentFailureMessage(sendBack.error, 'Could not return the document. Try again.')
            : null
        }
        onConfirm={(reason) => sendBack.mutate(reason)}
      />
    </div>
  );
}

/** One checklist item under review: the file, the decision, and its findings. */
export function ItemReview({
  studentId,
  item,
  role,
  onChanged,
}: {
  studentId: string;
  item: ChecklistItemView;
  role: Role;
  onChanged: () => Promise<unknown>;
}) {
  const version = item.currentDocument?.status === 'current' ? item.currentDocument : null;
  return (
    <div className="grid content-start gap-6">
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="review-item-heading"
            tabIndex={-1}
            className="text-base font-semibold outline-none"
          >
            {item.nameEn}
          </h2>
          <Badge tone={ITEM_STATUS_TONES[item.status]} dot>
            {ITEM_STATUS_LABELS[item.status]}
          </Badge>
        </div>
        {item.withTranslation ? (
          <p className="text-muted-foreground text-[13px]">With a certified English translation</p>
        ) : null}
        {item.statusReason ? (
          <p className="text-[13px]">
            <span className="font-medium">
              {item.status === 'returned' ? 'Returned: ' : 'Not needed: '}
            </span>
            {item.statusReason}
          </p>
        ) : null}
      </div>
      {version ? (
        <>
          {/* Keyed by the file, so a link for one document never shows under another. */}
          <DocumentPreview
            key={version.id}
            studentId={studentId}
            item={item}
            version={version}
            role={role}
            onChanged={onChanged}
          />
          {can(role, 'document.review') ? (
            <Decision
              key={`decision-${version.id}`}
              studentId={studentId}
              item={item}
              version={version}
              onChanged={onChanged}
            />
          ) : null}
        </>
      ) : (
        <EmptyState
          illustration={NoRecordsIllustration}
          className="py-10"
          title="No file to review"
          description={
            item.status === 'not_applicable'
              ? 'This document is marked not applicable for this student.'
              : 'Nothing has been uploaded for this document yet. It can be uploaded from the student’s Documents tab.'
          }
        />
      )}
      <Section title="Why it is asked for" card={false}>
        {item.reasons.length === 0 ? (
          <p className="text-muted-foreground text-[13px]">
            Added to the checklist by a colleague.
          </p>
        ) : (
          <ul className="grid gap-2 text-[13px]">
            {item.reasons.map((reason) => (
              <li key={reason.ruleId}>{reason.reasonEn}</li>
            ))}
          </ul>
        )}
      </Section>
      {version ? (
        <Suspense fallback={<AiRegionSkeleton label="Loading what AI read" />}>
          <DocumentReading
            key={`reading-${version.id}`}
            studentId={studentId}
            documentId={version.id}
            role={role}
          />
        </Suspense>
      ) : null}
      {version ? (
        <Suspense fallback={<AiRegionSkeleton label="Loading the findings" />}>
          <FindingsPanel
            key={`findings-${version.id}`}
            studentId={studentId}
            documentId={version.id}
            role={role}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
