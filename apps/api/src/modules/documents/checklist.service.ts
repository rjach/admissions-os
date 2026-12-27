import {
  canMoveChecklistItem,
  type Checklist,
  type ChecklistItemStatus,
  type ChecklistItemView,
  type GenerateChecklistBody,
} from '@aos/shared';
import {
  buildChecklist,
  resolveCorridor,
  StudentFactsSchema,
  type Corridor,
  type PackLibrary,
  type StudentFacts,
} from '@aos/shared/packs';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { openField, sealField, type FieldKey } from '../../platform/field-encryption';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import {
  DOCUMENT_VERSION_FIELDS,
  documentMemberIds,
  toDocumentVersion,
  type DocumentVersionRow,
} from './document-views';
import { findActiveApproval, refreshFileReviewState, revokeActiveApproval } from './file-state';
import {
  assertPermittedWording,
  changedMeanwhile,
  loadVisibleFile,
  type StaffFileWork,
} from './file-work';

const CHECKLIST_MODEL = 'DocumentChecklist';
const FACTS_FIELD = 'facts';
const CORRIDOR_SEPARATOR = '-';
const DATE_LENGTH = 'YYYY-MM-DD'.length;
/**
 * A checklist has at most one item per document type in its corridor, so it is
 * bounded by the packs. This cap only stops a runaway read.
 */
const MAX_CHECKLIST_ITEMS = 200;

export interface ChecklistDependencies {
  packs: PackLibrary;
  fieldKey: FieldKey;
}

/** The pack codes of a corridor code such as `np-au`. */
function corridorCodes(corridorCode: string): { source: string; destination: string } {
  const [source = '', destination = ''] = corridorCode.split(CORRIDOR_SEPARATOR);
  return { source, destination };
}

/**
 * The source pack for every organisation in Release 1, which serves Nepal to
 * Australia only (`docs/10-roadmap.md`). Read the organisation's country here
 * when a second source country arrives: that needs `countryCode` made
 * readable through the directory client, a reviewed change in `platform/db`.
 */
const RELEASE_1_SOURCE_PACK = 'np';

/**
 * The corridor for a student: Nepal as source, the student's destination.
 *
 * @throws AppError invalid_input when the destination is not recorded or no pack covers the pair
 */
function corridorFor(packs: PackLibrary, destinationCountry: string | null): Corridor {
  if (destinationCountry === null) {
    throw new AppError('invalid_input', 'Record the student’s destination first', {
      issues: [{ path: 'student.destinationCountry', message: 'Not recorded' }],
    });
  }
  const resolved = resolveCorridor(packs, RELEASE_1_SOURCE_PACK, destinationCountry.toLowerCase());
  if (!resolved.ok) {
    throw new AppError('invalid_input', 'No country pack covers this student’s corridor yet', {
      logContext: { destinationCountry },
    });
  }
  return resolved.corridor;
}

function sealFacts(fieldKey: FieldKey, orgId: string, facts: StudentFacts): string {
  return sealField(fieldKey, JSON.stringify(facts), {
    orgId,
    model: CHECKLIST_MODEL,
    field: FACTS_FIELD,
  });
}

function openFacts(fieldKey: FieldKey, orgId: string, sealed: string): StudentFacts {
  const text = openField(fieldKey, sealed, { orgId, model: CHECKLIST_MODEL, field: FACTS_FIELD });
  return StudentFactsSchema.parse(JSON.parse(text));
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  const leftSet = new Set(left);
  return leftSet.size === new Set(right).size && right.every((value) => leftSet.has(value));
}

interface ExistingChecklist {
  id: string;
  generation: number;
  undetermined: { ruleId: string }[];
}

/**
 * Builds or rebuilds the student's checklist from the corridor's country packs
 * and the facts given, and stores the pack versions used. Items keep their
 * files: a type no longer required is set aside, not deleted. When the set of
 * required documents changes, a file approval stops counting.
 *
 * @param body - The student's facts. Missing facts leave rules undetermined
 * @throws AppError not_found outside scope; invalid_input with no corridor; conflict on a concurrent rebuild
 */
export async function generateChecklist(
  work: StaffFileWork,
  deps: ChecklistDependencies,
  request: { studentId: string; body: GenerateChecklistBody },
): Promise<{ studentId: string; checklistId: string }> {
  const { db, actor } = work;
  const student = await loadVisibleFile(work, request.studentId);
  const corridor = corridorFor(deps.packs, student.destinationCountry);
  const built = buildChecklist(corridor, request.body.facts);
  const requirements = built.items.map((item) => ({
    documentType: item.documentType,
    nameEn: item.nameEn,
    withTranslation: item.withTranslation,
    reasons: item.reasons.map((reason) => ({ ...reason, sourceIds: [...reason.sourceIds] })),
  }));
  const undetermined = built.undetermined.map((rule) => ({
    ruleId: rule.ruleId,
    documentType: rule.documentType,
    missingFacts: [...rule.missingFacts],
  }));
  const content: ChecklistContent = {
    corridorCode: corridor.code,
    packVersions: corridor.manifests.map((manifest) => ({
      code: manifest.code,
      version: manifest.version,
      status: manifest.status,
      nextReview: manifest.next_review,
    })),
    requirements,
    undetermined,
    factsSealed: sealFacts(deps.fieldKey, actor.orgId, request.body.facts),
    recordedFactNames: Object.keys(request.body.facts),
    generatedByMemberId: work.memberId,
    generatedAt: work.now,
  };

  const existing: ExistingChecklist | null = await db.documentChecklist.findFirst({
    where: { studentId: student.id },
    select: { id: true, generation: true, undetermined: { select: { ruleId: true } } },
  });
  const checklistId = await saveChecklist(work, student.id, existing, content);
  const requirementsChanged = await syncItems(
    work,
    { studentId: student.id, checklistId },
    requirements,
  );
  const undeterminedChanged = !sameSet(
    existing?.undetermined.map((rule) => rule.ruleId) ?? [],
    undetermined.map((rule) => rule.ruleId),
  );
  if (requirementsChanged || undeterminedChanged) {
    await revokeActiveApproval(work, student.id, 'checklist_changed');
  }
  await refreshFileReviewState(work, student.id);
  return { studentId: student.id, checklistId };
}

interface ChecklistContent {
  corridorCode: string;
  packVersions: { code: string; version: string; status: string; nextReview: string }[];
  requirements: {
    documentType: string;
    nameEn: string;
    withTranslation: boolean;
    reasons: {
      ruleId: string;
      packCode: string;
      reasonEn: string;
      sourceIds: string[];
      retrievedOn: string;
      confidence: string;
    }[];
  }[];
  undetermined: { ruleId: string; documentType: string; missingFacts: string[] }[];
  factsSealed: string;
  recordedFactNames: string[];
  generatedByMemberId: string;
  generatedAt: Date;
}

async function saveChecklist(
  work: StaffFileWork,
  studentId: string,
  existing: ExistingChecklist | null,
  content: ChecklistContent,
): Promise<string> {
  const { db, actor } = work;
  if (!existing) {
    const created = await db.documentChecklist.create({
      data: { orgId: actor.orgId, studentId, generation: 1, ...content },
      select: { id: true },
    });
    return created.id;
  }
  // Conditional on the generation read, so two people rebuilding at once cannot both win.
  const updated = await db.documentChecklist.updateMany({
    where: { id: existing.id, generation: existing.generation },
    data: { generation: existing.generation + 1, ...content },
  });
  if (updated.count !== 1) throw changedMeanwhile('checklist', existing.id);
  return existing.id;
}

/**
 * Brings the items in line with the requirements in three writes: create the
 * new types, bring back types required again, set aside types no longer required.
 *
 * @returns Whether the set of current pack items changed
 */
async function syncItems(
  work: StaffFileWork,
  checklist: { studentId: string; checklistId: string },
  requirements: readonly { documentType: string; nameEn: string }[],
): Promise<boolean> {
  const { db, actor } = work;
  const { studentId, checklistId } = checklist;
  const existing = await db.checklistItem.findMany({
    where: { studentId },
    select: { documentType: true, source: true, inCurrentChecklist: true },
    take: MAX_CHECKLIST_ITEMS,
  });
  const required = requirements.map((requirement) => requirement.documentType);
  const before = existing
    .filter((item) => item.inCurrentChecklist && item.source === 'pack')
    .map((item) => item.documentType);
  const known = new Set(existing.map((item) => item.documentType));
  const added = requirements.filter((requirement) => !known.has(requirement.documentType));

  if (added.length > 0) {
    await db.checklistItem.createMany({
      data: added.map((requirement) => ({
        orgId: actor.orgId,
        studentId,
        checklistId,
        documentType: requirement.documentType,
        nameEn: requirement.nameEn,
        source: 'pack' as const,
        inCurrentChecklist: true,
      })),
    });
  }
  await db.checklistItem.updateMany({
    where: { studentId, documentType: { in: required }, inCurrentChecklist: false },
    data: { inCurrentChecklist: true, checklistId },
  });
  await db.checklistItem.updateMany({
    where: {
      studentId,
      source: 'pack',
      documentType: { notIn: required },
      inCurrentChecklist: true,
    },
    data: { inCurrentChecklist: false },
  });
  return !sameSet(before, required);
}

const ITEM_FIELDS = {
  id: true,
  documentType: true,
  nameEn: true,
  source: true,
  status: true,
  statusReason: true,
  inCurrentChecklist: true,
  reviewerMemberId: true,
  currentDocumentId: true,
} as const;

interface ItemRow {
  id: string;
  documentType: string;
  nameEn: string;
  source: ChecklistItemView['source'];
  status: ChecklistItemStatus;
  statusReason: string | null;
  inCurrentChecklist: boolean;
  reviewerMemberId: string | null;
  currentDocumentId: string | null;
}

async function openFindingCounts(
  db: TenantTransaction,
  studentId: string,
): Promise<ReadonlyMap<string, number>> {
  const groups = await db.documentFinding.groupBy({
    by: ['checklistItemId'],
    where: { studentId, status: 'open' },
    _count: { _all: true },
  });
  return new Map(
    groups
      .filter((group) => group.checklistItemId !== null)
      .map((group) => [group.checklistItemId ?? '', group._count._all]),
  );
}

function toItem(
  row: ItemRow,
  requirement: { withTranslation: boolean; reasons: ChecklistItemView['reasons'] } | undefined,
  context: {
    documents: ReadonlyMap<string, DocumentVersionRow>;
    names: MemberNames;
    findings: ReadonlyMap<string, number>;
  },
): ChecklistItemView {
  const current =
    row.currentDocumentId === null ? undefined : context.documents.get(row.currentDocumentId);
  return {
    id: row.id,
    documentType: row.documentType,
    nameEn: row.nameEn,
    withTranslation: requirement?.withTranslation ?? false,
    source: row.source,
    reasons: requirement?.reasons ?? [],
    status: row.status,
    statusReason: row.statusReason,
    inCurrentChecklist: row.inCurrentChecklist,
    reviewer: memberRef(context.names, row.reviewerMemberId),
    currentDocument: current ? toDocumentVersion(current, context.names) : null,
    openFindingCount: context.findings.get(row.id) ?? 0,
  };
}

function asConfidence(value: string): 'H' | 'M' | 'L' {
  return value === 'H' || value === 'M' ? value : 'L';
}

/**
 * The student's checklist with each item's status, current file, the rules
 * that ask for it and the packs used, including whether a pack is a draft or
 * past its review date. Fact values are not shown: only which are recorded.
 *
 * Packs past review are judged against `work.now`.
 *
 * @throws AppError not_found outside scope
 */
export async function readChecklist(work: StaffFileWork, studentId: string): Promise<Checklist> {
  const { db } = work;
  const student = await loadVisibleFile(work, studentId);
  const checklist = await db.documentChecklist.findFirst({
    where: { studentId: student.id },
    select: {
      id: true,
      corridorCode: true,
      generation: true,
      generatedAt: true,
      generatedByMemberId: true,
      packVersions: true,
      requirements: true,
      undetermined: true,
      recordedFactNames: true,
    },
  });
  if (!checklist) return { studentId: student.id, checklist: null };

  const items: ItemRow[] = await db.checklistItem.findMany({
    where: { studentId: student.id },
    orderBy: { id: 'asc' },
    take: MAX_CHECKLIST_ITEMS,
    select: ITEM_FIELDS,
  });
  const documentIds = items.flatMap((item) =>
    item.currentDocumentId === null ? [] : [item.currentDocumentId],
  );
  const documents: DocumentVersionRow[] =
    documentIds.length === 0
      ? []
      : await db.document.findMany({
          where: { id: { in: documentIds }, studentId: student.id, purpose: 'checklist' },
          select: DOCUMENT_VERSION_FIELDS,
        });
  const approval = await findActiveApproval(db, student.id);
  const fileState = await db.student.findUniqueOrThrow({
    where: { id: student.id },
    select: { fileReviewState: true },
  });
  const names = await loadMemberNames(db, [
    checklist.generatedByMemberId,
    approval?.approvedByMemberId,
    ...items.map((item) => item.reviewerMemberId),
    ...documents.flatMap(documentMemberIds),
  ]);
  const context = {
    documents: new Map(documents.map((document) => [document.id, document])),
    names,
    findings: await openFindingCounts(db, student.id),
  };
  const requirements = new Map(
    checklist.requirements.map((requirement) => [
      requirement.documentType,
      {
        withTranslation: requirement.withTranslation,
        reasons: requirement.reasons.map((reason) => ({
          ...reason,
          confidence: asConfidence(reason.confidence),
        })),
      },
    ]),
  );
  const nameOfType = new Map(items.map((item) => [item.documentType, item.nameEn]));
  const today = work.now.toISOString().slice(0, DATE_LENGTH);

  return {
    studentId: student.id,
    checklist: {
      id: checklist.id,
      corridor: checklist.corridorCode,
      generation: checklist.generation,
      generatedAt: checklist.generatedAt.toISOString(),
      generatedBy: memberRef(names, checklist.generatedByMemberId),
      packVersions: checklist.packVersions.map((pack) => ({
        code: pack.code,
        version: pack.version,
        status: pack.status === 'released' ? 'released' : 'draft',
        nextReview: pack.nextReview,
        // ISO dates of equal length sort as text in date order.
        isPastReview: today > pack.nextReview,
      })),
      // Names only: which facts are recorded is not sensitive; their values are.
      recordedFacts: checklist.recordedFactNames,
      undetermined: checklist.undetermined.map((rule) => ({
        ...rule,
        nameEn: nameOfType.get(rule.documentType) ?? rule.documentType,
      })),
      items: items.map((item) => toItem(item, requirements.get(item.documentType), context)),
      fileApproval: approval
        ? {
            id: approval.id,
            approvedBy: memberRef(names, approval.approvedByMemberId),
            approvedAt: approval.approvedAt.toISOString(),
          }
        : null,
      fileReviewState: fileState.fileReviewState ?? 'none',
    },
  };
}

/**
 * Reads the facts behind the checklist in clear. They include a prior visa
 * refusal, so the route writes `checklist.reveal_facts` in the same transaction.
 *
 * @throws AppError not_found outside scope or when no facts are recorded
 */
export async function revealChecklistFacts(
  work: StaffFileWork,
  deps: ChecklistDependencies,
  studentId: string,
): Promise<{ studentId: string; facts: StudentFacts }> {
  const student = await loadVisibleFile(work, studentId);
  const checklist = await work.db.documentChecklist.findFirst({
    where: { studentId: student.id },
    select: { factsSealed: true },
  });
  if (!checklist?.factsSealed) throw notFound('Checklist', { studentId: student.id });
  return {
    studentId: student.id,
    facts: openFacts(deps.fieldKey, work.actor.orgId, checklist.factsSealed),
  };
}

async function loadChecklistOf(db: TenantTransaction, studentId: string) {
  const checklist = await db.documentChecklist.findFirst({
    where: { studentId },
    select: { id: true, corridorCode: true },
  });
  if (!checklist) {
    throw new AppError('conflict', 'Build the checklist first', { logContext: { studentId } });
  }
  return checklist;
}

/**
 * Asks for a document the packs do not require for this student, such as a
 * name verification to settle a difference between two documents. Only a
 * document type from the student's corridor packs may be added.
 *
 * @throws AppError not_found outside scope; invalid_input for a type the packs do not list;
 *   conflict when it is already on the checklist
 */
export async function addChecklistItem(
  work: StaffFileWork,
  deps: ChecklistDependencies,
  request: { studentId: string; documentType: string },
): Promise<{ studentId: string; itemId: string }> {
  const { db, actor } = work;
  const student = await loadVisibleFile(work, request.studentId);
  const checklist = await loadChecklistOf(db, student.id);
  const { source, destination } = corridorCodes(checklist.corridorCode);
  const corridor = resolveCorridor(deps.packs, source, destination);
  const type = corridor.ok ? corridor.corridor.documentTypes.get(request.documentType) : undefined;
  if (!type) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'body.documentType', message: 'Not a document type in this corridor' }],
    });
  }
  const existing = await db.checklistItem.findFirst({
    where: { studentId: student.id, documentType: type.code },
    select: { id: true, inCurrentChecklist: true },
  });
  if (existing?.inCurrentChecklist) {
    throw new AppError('conflict', 'This document is already on the checklist');
  }
  let itemId: string;
  if (existing) {
    await db.checklistItem.update({
      where: { id: existing.id },
      data: { inCurrentChecklist: true, checklistId: checklist.id },
      select: { id: true },
    });
    itemId = existing.id;
  } else {
    const created = await db.checklistItem.create({
      data: {
        orgId: actor.orgId,
        studentId: student.id,
        checklistId: checklist.id,
        documentType: type.code,
        nameEn: type.name_en,
        source: 'staff',
        inCurrentChecklist: true,
      },
      select: { id: true },
    });
    itemId = created.id;
  }
  await revokeActiveApproval(work, student.id, 'checklist_changed');
  await refreshFileReviewState(work, student.id);
  return { studentId: student.id, itemId };
}

interface LoadedItem {
  id: string;
  status: ChecklistItemStatus;
  currentDocumentId: string | null;
  inCurrentChecklist: boolean;
}

/**
 * Loads one checklist item of a student already checked for scope.
 *
 * @throws AppError not_found when the item is not the student's
 */
export async function loadItem(
  db: TenantTransaction,
  studentId: string,
  itemId: string,
): Promise<LoadedItem> {
  const item = await db.checklistItem.findFirst({
    where: { id: itemId, studentId },
    select: { id: true, status: true, currentDocumentId: true, inCurrentChecklist: true },
  });
  if (!item) throw notFound('Checklist item', { itemId });
  return item;
}

function assertMove(item: LoadedItem, to: ChecklistItemStatus): void {
  if (!canMoveChecklistItem(item.status, to)) {
    throw new AppError('conflict', 'This document cannot move to that status from where it is', {
      logContext: { itemId: item.id, from: item.status, to },
    });
  }
}

/**
 * Moves an item to a new status only if nobody moved it since it was read.
 *
 * @throws AppError conflict when it changed meanwhile
 */
export async function moveItem(
  db: TenantTransaction,
  item: LoadedItem,
  data: Parameters<TenantTransaction['checklistItem']['updateMany']>[0]['data'] & {
    status: ChecklistItemStatus;
  },
): Promise<void> {
  const moved = await db.checklistItem.updateMany({
    where: {
      id: item.id,
      status: item.status,
      // An item never uploaded has no currentDocumentId field at all, and `null` alone does not
      // match an absent field on MongoDB (backend.md, "Database").
      ...(item.currentDocumentId === null
        ? { OR: [{ currentDocumentId: { isSet: false } }, { currentDocumentId: null }] }
        : { currentDocumentId: item.currentDocumentId }),
    },
    data,
  });
  if (moved.count !== 1) throw changedMeanwhile('document', item.id);
}

/**
 * Marks an item as not needed for this student, with the reason. Only a
 * missing or returned item can be set aside.
 *
 * @throws AppError not_found outside scope; conflict from another status; invalid_input for forbidden wording
 */
export async function markItemNotApplicable(
  work: StaffFileWork,
  request: { studentId: string; itemId: string; reason: string },
): Promise<{ studentId: string; itemId: string }> {
  assertPermittedWording(request.reason, 'body.reason');
  const student = await loadVisibleFile(work, request.studentId);
  const item = await loadItem(work.db, student.id, request.itemId);
  assertMove(item, 'not_applicable');
  await moveItem(work.db, item, {
    status: 'not_applicable',
    statusReason: request.reason,
    decidedByMemberId: work.memberId,
    decidedAt: work.now,
  });
  await refreshFileReviewState(work, student.id);
  return { studentId: student.id, itemId: item.id };
}

/**
 * Puts an item marked not applicable back on the list: missing again, or
 * returned when a file was already uploaded for it. The file approval stops counting.
 *
 * @throws AppError not_found outside scope; conflict when it is not marked not applicable
 */
export async function reopenItem(
  work: StaffFileWork,
  request: { studentId: string; itemId: string },
): Promise<{ studentId: string; itemId: string }> {
  const student = await loadVisibleFile(work, request.studentId);
  const item = await loadItem(work.db, student.id, request.itemId);
  const to: ChecklistItemStatus = item.currentDocumentId === null ? 'missing' : 'returned';
  if (item.status !== 'not_applicable') {
    throw new AppError('conflict', 'Only an item marked not applicable can be reopened');
  }
  assertMove(item, to);
  await moveItem(work.db, item, {
    status: to,
    statusReason: null,
    decidedByMemberId: work.memberId,
    decidedAt: work.now,
  });
  await revokeActiveApproval(work, student.id, 'checklist_changed');
  await refreshFileReviewState(work, student.id);
  return { studentId: student.id, itemId: item.id };
}
