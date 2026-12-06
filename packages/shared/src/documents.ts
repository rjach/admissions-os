import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { StudentFactsSchema } from './packs/facts';
import { MemberRefSchema } from './records';
import { STUDENT_STAGES } from './students';

/**
 * Documents: the checklist on `/students/[id]/documents`, uploads, the review
 * queue on `/review` and file approval (`docs/02-product-map.md`, Documents;
 * `docs/03-workflows.md`, step 4).
 *
 * The product never alters a document and never labels one as genuine or
 * not. A reviewer approves it or returns it with a reason the student sees.
 */

/** Where one checklist item stands. */
export const CHECKLIST_ITEM_STATUSES = [
  'missing',
  // A clean file has arrived and waits for a person.
  'uploaded',
  // A reviewer has opened it.
  'in_review',
  'approved',
  // Sent back with a reason the student sees.
  'returned',
  // A reviewer decided the file does not need it, with a reason.
  'not_applicable',
] as const;
export type ChecklistItemStatus = (typeof CHECKLIST_ITEM_STATUSES)[number];

/**
 * Allowed moves of a checklist item. `uploaded` is reached only by a clean
 * upload, and a new upload is always allowed except on an item marked not
 * applicable: it supersedes the current version, it never overwrites it.
 * Which person may make a move is decided by the permission of the action.
 */
export const CHECKLIST_ITEM_TRANSITIONS: Readonly<
  Record<ChecklistItemStatus, readonly ChecklistItemStatus[]>
> = {
  missing: ['uploaded', 'not_applicable'],
  uploaded: ['uploaded', 'in_review', 'approved', 'returned'],
  in_review: ['uploaded', 'approved', 'returned'],
  approved: ['uploaded', 'returned'],
  returned: ['uploaded', 'not_applicable'],
  not_applicable: ['missing', 'returned'],
};

/**
 * Whether a checklist item may move between two statuses. Deny by default.
 *
 * @returns true only when the table lists the move
 */
export function canMoveChecklistItem(from: ChecklistItemStatus, to: ChecklistItemStatus): boolean {
  return CHECKLIST_ITEM_TRANSITIONS[from].includes(to);
}

/** Statuses that count as done when a file is approved. */
export const SETTLED_ITEM_STATUSES: readonly ChecklistItemStatus[] = ['approved', 'not_applicable'];
/** Statuses that wait for a reviewer. */
export const AWAITING_REVIEW_ITEM_STATUSES: readonly ChecklistItemStatus[] = [
  'uploaded',
  'in_review',
];

/** Where one uploaded file stands. */
export const DOCUMENT_FILE_STATUSES = [
  // Ticket issued; the file is in quarantine or not uploaded yet.
  'pending_check',
  // The upload check refused it and the file was deleted.
  'rejected',
  // The checked file the item points at.
  'current',
  // A later upload replaced it. Kept, never overwritten.
  'superseded',
] as const;
export type DocumentFileStatus = (typeof DOCUMENT_FILE_STATUSES)[number];

/** Why the upload check refused a file. Never a word about authenticity. */
export const UPLOAD_REJECTION_REASONS = ['type', 'size', 'pages', 'malware'] as const;

/**
 * Where an upload check stands. The completion call always answers `pending`:
 * the check runs in the background, and the screen polls
 * `GET /students/:studentId/documents/:documentId/check` until it changes.
 * `failed`: the check gave up after its retries; the file stays in quarantine
 * and nothing can use it. Upload it again, or complete it again to retry.
 */
export const UPLOAD_OUTCOMES = ['clean', 'rejected', 'pending', 'failed'] as const;

export const DOCUMENT_DECISIONS = ['approved', 'returned'] as const;

/** Who uploaded a file: a colleague now, the student from the portal later. */
export const UPLOADER_KINDS = ['member', 'student'] as const;

export const CHECKLIST_ITEM_SOURCES = ['pack', 'staff'] as const;

/**
 * Where a student's file stands for the review queue. Kept on the student so
 * the queue reads one indexed list in each person's scope.
 */
export const FILE_REVIEW_STATES = [
  'none',
  'documents_awaiting_review',
  'ready_for_approval',
  'approved',
] as const;
export type FileReviewState = (typeof FILE_REVIEW_STATES)[number];
/** States the review queue lists. */
export const QUEUED_FILE_REVIEW_STATES = [
  'documents_awaiting_review',
  'ready_for_approval',
] as const;

const REASON_MIN_LENGTH = 3;
const REASON_MAX_LENGTH = 1000;
const DOCUMENT_TYPE_PATTERN = /^[a-z]{2}\.[a-z0-9_]+$/;

/**
 * A reason a reviewer writes: why a document is returned (the student reads
 * it) or why an item does not apply. Say what is missing or what differs.
 */
export const ReviewReasonSchema = z
  .string()
  .check(z.trim(), z.minLength(REASON_MIN_LENGTH), z.maxLength(REASON_MAX_LENGTH));

/** A document type code from a country pack, such as `np.passport`. */
export const DocumentTypeCodeSchema = z
  .string()
  .check(z.regex(DOCUMENT_TYPE_PATTERN, 'Expected a document type code such as np.passport'));

export const ChecklistItemParamsSchema = z.strictObject({
  studentId: ObjectIdSchema,
  itemId: ObjectIdSchema,
});

export const StudentDocumentParamsSchema = z.strictObject({
  studentId: ObjectIdSchema,
  documentId: ObjectIdSchema,
});

/** The student's facts the pack rules test. Every fact is optional; a missing one leaves rules undetermined. */
export const GenerateChecklistBodySchema = z.strictObject({ facts: StudentFactsSchema });

export const AddChecklistItemBodySchema = z.strictObject({ documentType: DocumentTypeCodeSchema });

export const ReviewReasonBodySchema = z.strictObject({ reason: ReviewReasonSchema });

export const ChecklistReasonSchema = z.object({
  ruleId: z.string(),
  packCode: z.string(),
  reasonEn: z.string(),
  sourceIds: z.array(z.string()),
  retrievedOn: z.string(),
  confidence: z.enum(['H', 'M', 'L']),
});

/** A pack the checklist was built from. A draft or a pack past review is shown as such. */
export const PackVersionUsedSchema = z.object({
  code: z.string(),
  version: z.string(),
  status: z.enum(['draft', 'released']),
  nextReview: z.string(),
  isPastReview: z.boolean(),
});

const UploaderSchema = z.object({
  kind: z.enum(UPLOADER_KINDS),
  /** The colleague who uploaded; null when the student did. */
  member: z.nullable(MemberRefSchema),
});

/** One uploaded file. What it holds is never shown here: only its facts and its review. */
export const DocumentVersionSchema = z.object({
  id: z.string(),
  /** Numbered when the file passes its check. */
  version: z.nullable(z.number()),
  status: z.enum(DOCUMENT_FILE_STATUSES),
  rejectionReason: z.nullable(z.enum(UPLOAD_REJECTION_REASONS)),
  uploadedBy: UploaderSchema,
  uploadedAt: z.string(),
  checkedAt: z.nullable(z.string()),
  bytes: z.nullable(z.number()),
  format: z.nullable(z.string()),
  pages: z.nullable(z.number()),
  /** SHA-256 of the stored bytes, so the file approved is provably the file sent. */
  sha256: z.nullable(z.string()),
  decision: z.nullable(z.enum(DOCUMENT_DECISIONS)),
  decisionReason: z.nullable(z.string()),
  decidedBy: z.nullable(MemberRefSchema),
  decidedAt: z.nullable(z.string()),
});

export const ChecklistItemSchema = z.object({
  id: z.string(),
  documentType: z.string(),
  nameEn: z.string(),
  withTranslation: z.boolean(),
  source: z.enum(CHECKLIST_ITEM_SOURCES),
  /** Every pack rule that asks for this document, with its source and confidence. Empty for staff items. */
  reasons: z.array(ChecklistReasonSchema),
  status: z.enum(CHECKLIST_ITEM_STATUSES),
  /** The return reason the student sees, or why the item does not apply. */
  statusReason: z.nullable(z.string()),
  /** False when a later generation no longer asks for it. Kept, with its files. */
  inCurrentChecklist: z.boolean(),
  reviewer: z.nullable(MemberRefSchema),
  currentDocument: z.nullable(DocumentVersionSchema),
  /** Findings for a person to look at (filled by document checks in a later release). */
  openFindingCount: z.number(),
});

export const UndeterminedRequirementSchema = z.object({
  ruleId: z.string(),
  documentType: z.string(),
  nameEn: z.string(),
  /** Facts to record before the rule can be decided. */
  missingFacts: z.array(z.string()),
});

export const FileApprovalSchema = z.object({
  id: z.string(),
  approvedBy: z.nullable(MemberRefSchema),
  approvedAt: z.string(),
});

export const ChecklistSchema = z.object({
  studentId: z.string(),
  checklist: z.nullable(
    z.object({
      id: z.string(),
      corridor: z.string(),
      generation: z.number(),
      generatedAt: z.string(),
      generatedBy: z.nullable(MemberRefSchema),
      packVersions: z.array(PackVersionUsedSchema),
      /** Names of the facts recorded. Their values are read through the audited reveal. */
      recordedFacts: z.array(z.string()),
      undetermined: z.array(UndeterminedRequirementSchema),
      /** Bounded by the corridor's document types: one item per type. */
      items: z.array(ChecklistItemSchema),
      fileApproval: z.nullable(FileApprovalSchema),
      fileReviewState: z.enum(FILE_REVIEW_STATES),
    }),
  ),
});

export const ChecklistChangeResultSchema = z.object({
  studentId: z.string(),
  checklistId: z.string(),
});
export const ChecklistItemChangeResultSchema = z.object({
  studentId: z.string(),
  itemId: z.string(),
});
export const DocumentChangeResultSchema = z.object({
  studentId: z.string(),
  documentId: z.string(),
});
export const FileApprovalResultSchema = z.object({ studentId: z.string(), approvalId: z.string() });

export const RevealedChecklistFactsSchema = z.object({
  studentId: z.string(),
  facts: StudentFactsSchema,
});

/** A one-time permission for the browser to send one file straight to storage. */
export const UploadTicketSchema = z.object({
  documentId: z.string(),
  uploadUrl: z.string(),
  /** Signed form fields to send with the file, unchanged. */
  fields: z.record(z.string(), z.string()),
});

export const UploadCompletionSchema = z.object({
  documentId: z.string(),
  studentId: z.string(),
  outcome: z.enum(UPLOAD_OUTCOMES),
  rejectionReason: z.nullable(z.enum(UPLOAD_REJECTION_REASONS)),
});

/** A link that downloads one document and stops working after `expiresInSeconds`. Never store or share it. */
export const DownloadLinkSchema = z.object({
  documentId: z.string(),
  url: z.string(),
  expiresInSeconds: z.number(),
});

export const DocumentVersionsQuerySchema = PageQuerySchema;

export const ReviewQueueQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  state: z.optional(z.enum(QUEUED_FILE_REVIEW_STATES)),
  documentationOfficerMemberId: z.optional(ObjectIdSchema),
  branchId: z.optional(ObjectIdSchema),
});

/** One file in the review queue, oldest wait first. */
export const ReviewQueueFileSchema = z.object({
  studentId: z.string(),
  fullName: z.string(),
  branchId: z.string(),
  stage: z.enum(STUDENT_STAGES),
  documentationOfficer: z.nullable(MemberRefSchema),
  state: z.enum(QUEUED_FILE_REVIEW_STATES),
  /** When the file entered this state. */
  since: z.string(),
  counts: z.object({
    awaitingReview: z.number(),
    approved: z.number(),
    missing: z.number(),
    returned: z.number(),
  }),
});

export type GenerateChecklistBody = z.infer<typeof GenerateChecklistBodySchema>;
export type Checklist = z.infer<typeof ChecklistSchema>;
export type ChecklistItemView = z.infer<typeof ChecklistItemSchema>;
export type DocumentVersion = z.infer<typeof DocumentVersionSchema>;
export type ReviewQueueQuery = z.infer<typeof ReviewQueueQuerySchema>;
export type ReviewQueueFile = z.infer<typeof ReviewQueueFileSchema>;
export type UploadCompletion = z.infer<typeof UploadCompletionSchema>;
export type UploadRejectionReason = (typeof UPLOAD_REJECTION_REASONS)[number];
export type UploaderKind = (typeof UPLOADER_KINDS)[number];
