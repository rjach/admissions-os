import {
  canMoveStage,
  can,
  DESTINATION_COUNTRIES,
  FURTHER_INFORMATION_TASK_TITLE,
  nextStages,
  VISA_CASE_OPENS_AT,
  VISA_CLOSED_STAGES,
  VISA_PREPARATION_STAGES,
  VISA_REFUSAL_CATEGORIES,
  VISA_SIGNED_OFF_STAGES,
  VISA_STAGE_MACHINE,
  type ChangeVisaStageBody,
  type UpdateVisaCaseBody,
  type VisaCase,
  type VisaLodgeGate,
  type VisaStage,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import * as z from 'zod';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { openField, sealField, type FieldKey } from '../../platform/field-encryption';
import { loadVisibleApplication } from '../applications';
import { memberRef } from '../members';
import { isoDay } from '../providers';
import { isGatePassed } from '../students';
import { createTask } from '../tasks';
import { fundsLodgeGates } from './funds-worksheet.service';
import { loadVisibleVisaCase, type VisaCaseCore } from './visa-scope';
import { destinationPack, type VisaWork } from './visa-work';
import { loadListContext, toListItem, VISA_LIST_FIELDS } from './visa-board.service';

/**
 * Visa cases (`docs/03-workflows.md`, steps 8 and 9). Stages move only
 * through VISA_STAGE_MACHINE, with a conditional write. Lodgement and every
 * decision happen outside the product; a person records them here. Nothing
 * here changes the student's own stage.
 */

const VISA_CASE_MODEL = 'VisaCase';
const HEALTH_FIELD = 'healthExamination';
const REFUSAL_FIELD = 'refusal';

type Destination = (typeof DESTINATION_COUNTRIES)[number];

function asDestination(value: string): Destination {
  const known = DESTINATION_COUNTRIES.find((country) => country === value);
  if (!known) throw new Error('Visa case destination is not a served country');
  return known;
}

function isClosed(stage: VisaStage): boolean {
  return VISA_CLOSED_STAGES.some((closed) => closed === stage);
}

function isPreparation(stage: VisaStage): boolean {
  return VISA_PREPARATION_STAGES.some((preparation) => preparation === stage);
}

function isSignedOff(stage: VisaStage): boolean {
  return VISA_SIGNED_OFF_STAGES.some((signedOff) => signedOff === stage);
}

function assertNotInFuture(day: string, now: Date, path: string): void {
  // ISO dates of equal length sort as text in date order.
  if (day <= isoDay(now)) return;
  throw new AppError('invalid_input', 'A date cannot be in the future', {
    issues: [{ path, message: 'Expected a date on or before today' }],
  });
}

// ---------- Sealed values ----------

const SealedHealthSchema = z.object({ examinedOn: z.string(), reference: z.string() });
const SealedRefusalSchema = z.object({
  decidedOn: z.string(),
  categories: z.array(z.enum(VISA_REFUSAL_CATEGORIES)),
});

function seal(work: VisaWork, field: string, value: unknown): string {
  return sealField(work.fieldKey, JSON.stringify(value), {
    orgId: work.actor.orgId,
    model: VISA_CASE_MODEL,
    field,
  });
}

function open<T>(
  fieldKey: FieldKey,
  orgId: string,
  field: string,
  sealed: string,
  schema: z.ZodType<T>,
): T {
  const text = openField(fieldKey, sealed, { orgId, model: VISA_CASE_MODEL, field });
  return schema.parse(JSON.parse(text));
}

// ---------- One case ----------

const VISA_DETAIL_FIELDS = {
  ...VISA_LIST_FIELDS,
  destinationCountry: true,
  branchId: true,
  packCode: true,
  packVersion: true,
  openedByMemberId: true,
  coeNumber: true,
  courseStartsOn: true,
  courseEndsOn: true,
  oshcProviderName: true,
  oshcStartsOn: true,
  oshcEndsOn: true,
  healthExaminationSealed: true,
  biometricsOn: true,
  lodgedOn: true,
  lodgementReference: true,
  furtherInformationTaskId: true,
  grantedOn: true,
  visaExpiresOn: true,
  grantConditions: true,
  refusalSealed: true,
  createdAt: true,
} as const;

/** The case's own records the lodge gate reads. */
interface LodgeGateRecords {
  id: string;
  studentId: string;
  destinationCountry: string;
  oshcProviderName: string | null;
  healthExaminationSealed: string | null;
  biometricsOn: string | null;
}

/**
 * The ready-to-lodge gates still closed (Release 1 plan, area 5): an active
 * file approval; OSHC, health examination and biometrics recorded; a saved
 * funds worksheet with a total, no shortfall, evidence still approved and
 * figures from the current pack.
 *
 * @returns The closed gates, empty when the file may be signed off
 */
export async function lodgeGates(
  db: TenantTransaction,
  packs: PackLibrary,
  record: LodgeGateRecords,
): Promise<VisaLodgeGate[]> {
  const closed: VisaLodgeGate[] = [];
  if (!(await isGatePassed(db, record.studentId, 'file_approval'))) {
    closed.push('file_approval_missing');
  }
  if (record.oshcProviderName === null) closed.push('oshc_missing');
  if (record.healthExaminationSealed === null) closed.push('health_examination_missing');
  if (record.biometricsOn === null) closed.push('biometrics_missing');
  const pack = destinationPack(packs, record.destinationCountry);
  closed.push(
    ...(await fundsLodgeGates(db, {
      visaCaseId: record.id,
      studentId: record.studentId,
      currentPackVersion: pack.manifest.version,
    })),
  );
  return closed;
}

/**
 * One visa case with the moves the person may make and, while it is in
 * preparation, the ready-to-lodge gates still closed. Sealed values are
 * reported as set or not, never sent.
 *
 * @throws AppError not_found outside scope or in another organisation
 */
export async function readVisaCase(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { visaCaseId: string; packs: PackLibrary },
): Promise<VisaCase> {
  const visible = await loadVisibleVisaCase(db, actor, actorMemberId, request.visaCaseId);
  const row = await db.visaCase.findUniqueOrThrow({
    where: { id: visible.id },
    select: VISA_DETAIL_FIELDS,
  });
  const context = await loadListContext(db, [row], [row.openedByMemberId]);
  const gates = isPreparation(row.stage) ? await lodgeGates(db, request.packs, row) : [];
  return {
    ...toListItem(row, context),
    destinationCountry: asDestination(row.destinationCountry),
    branchId: row.branchId,
    pack: { code: row.packCode, version: row.packVersion },
    coe:
      row.coeNumber !== null && row.courseStartsOn !== null && row.courseEndsOn !== null
        ? {
            number: row.coeNumber,
            courseStartsOn: row.courseStartsOn,
            courseEndsOn: row.courseEndsOn,
          }
        : null,
    oshc:
      row.oshcProviderName !== null && row.oshcStartsOn !== null && row.oshcEndsOn !== null
        ? { providerName: row.oshcProviderName, startsOn: row.oshcStartsOn, endsOn: row.oshcEndsOn }
        : null,
    healthExamination: { isSet: row.healthExaminationSealed !== null },
    biometricsOn: row.biometricsOn,
    lodgement:
      row.lodgedOn !== null && row.lodgementReference !== null
        ? { lodgedOn: row.lodgedOn, reference: row.lodgementReference }
        : null,
    furtherInformation:
      row.furtherInformationDueOn === null
        ? null
        : { dueOn: row.furtherInformationDueOn, taskId: row.furtherInformationTaskId },
    grant:
      row.grantedOn !== null && row.visaExpiresOn !== null
        ? {
            grantedOn: row.grantedOn,
            visaExpiresOn: row.visaExpiresOn,
            conditions: row.grantConditions,
          }
        : null,
    refusal: { isSet: row.refusalSealed !== null },
    openedBy: memberRef(context.names, row.openedByMemberId),
    createdAt: row.createdAt.toISOString(),
    nextStages: nextStages(VISA_STAGE_MACHINE, row.stage, actor.role),
    lodgeGates: gates,
  };
}

// ---------- Opening ----------

const PRISMA_UNIQUE_VIOLATION = 'P2002';

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === PRISMA_UNIQUE_VIOLATION
  );
}

function caseExists(applicationId: string): AppError {
  return new AppError('conflict', 'This student already has an open visa case', {
    issues: [{ path: 'visa_case', message: 'open_case_exists' }],
    logContext: { applicationId },
  });
}

/**
 * Opens the visa case for an application whose CoE is issued. One case per
 * application and at most one open case per student; both are unique
 * indexes, so two people opening at once cannot make two. The scope is
 * copied from the student, as applications do.
 *
 * @throws AppError not_found outside scope; conflict for an application not at `coe_issued`
 *   or a student with an open case already
 */
export async function openVisaCase(
  work: VisaWork,
  request: { applicationId: string },
): Promise<{ visaCaseId: string; studentId: string }> {
  const { db, actor } = work;
  const application = await loadVisibleApplication(db, actor, work.memberId, request.applicationId);
  if (application.stage !== VISA_CASE_OPENS_AT) {
    throw new AppError('conflict', 'A visa case opens from an application whose CoE is issued', {
      issues: [{ path: 'application_stage', message: application.stage }],
      logContext: { applicationId: application.id },
    });
  }
  const existing = await db.visaCase.count({
    where: {
      OR: [{ applicationId: application.id }, { studentSlot: application.studentId }],
    },
  });
  if (existing > 0) throw caseExists(application.id);
  const destination = await db.application.findUniqueOrThrow({
    where: { id: application.id },
    select: { destinationCountry: true },
  });
  const pack = destinationPack(work.packs, destination.destinationCountry);
  const scope = await db.student.findUniqueOrThrow({
    where: { id: application.studentId },
    select: { branchId: true, counsellorMemberId: true, documentationOfficerMemberId: true },
  });
  try {
    const created = await db.visaCase.create({
      data: {
        orgId: actor.orgId,
        applicationId: application.id,
        studentId: application.studentId,
        studentSlot: application.studentId,
        destinationCountry: destination.destinationCountry,
        packCode: pack.manifest.code,
        packVersion: pack.manifest.version,
        stage: 'evidence_gathering',
        stageChangedAt: work.now,
        branchId: scope.branchId,
        counsellorMemberId: scope.counsellorMemberId,
        documentationOfficerMemberId: scope.documentationOfficerMemberId,
        openedByMemberId: work.memberId,
      },
      select: { id: true },
    });
    await db.visaStageChange.create({
      data: {
        orgId: actor.orgId,
        visaCaseId: created.id,
        studentId: application.studentId,
        fromStage: null,
        toStage: 'evidence_gathering',
        changedByMemberId: work.memberId,
      },
      select: { id: true },
    });
    return { visaCaseId: created.id, studentId: application.studentId };
  } catch (error) {
    if (isUniqueViolation(error)) throw caseExists(application.id);
    throw error;
  }
}

// ---------- Records ----------

const GATE_RECORDS: readonly (keyof UpdateVisaCaseBody)[] = [
  'oshc',
  'healthExamination',
  'biometricsOn',
];

function assertOpen(visaCase: VisaCaseCore): void {
  if (!isClosed(visaCase.stage)) return;
  throw new AppError('conflict', 'This visa case is closed', {
    issues: [{ path: 'visa_stage', message: visaCase.stage }],
    logContext: { visaCaseId: visaCase.id },
  });
}

function assertGateRecordsKept(visaCase: VisaCaseCore, body: UpdateVisaCaseBody): void {
  if (!isSignedOff(visaCase.stage)) return;
  const cleared = GATE_RECORDS.filter((field) => body[field] === null);
  if (cleared.length === 0) return;
  throw new AppError('conflict', 'The file was signed off with this record. Move it back first', {
    issues: cleared.map((field) => ({ path: `body.${field}`, message: 'signed_off' })),
    logContext: { visaCaseId: visaCase.id },
  });
}

/** `undefined` leaves a field alone, `null` clears it, a value sets it. */
function pick<TIn, TOut>(value: TIn | null | undefined, read: (present: TIn) => TOut) {
  if (value === undefined) return undefined;
  return value === null ? null : read(value);
}

/**
 * Records or corrects the CoE, OSHC, health examination and biometrics. The
 * health examination is sealed before it is written. A signed-off file keeps
 * its gate records: they can be corrected, not cleared.
 *
 * @throws AppError not_found outside scope; conflict for a closed case or a cleared
 *   gate record after sign-off; invalid_input for a date in the future
 */
export async function updateVisaCase(
  work: VisaWork,
  request: { visaCaseId: string; body: UpdateVisaCaseBody },
): Promise<{ visaCaseId: string; studentId: string }> {
  const { db } = work;
  const { body } = request;
  const visaCase = await loadVisibleVisaCase(db, work.actor, work.memberId, request.visaCaseId);
  assertOpen(visaCase);
  assertGateRecordsKept(visaCase, body);
  if (body.healthExamination) {
    assertNotInFuture(body.healthExamination.examinedOn, work.now, 'body.healthExamination');
  }
  if (body.biometricsOn) assertNotInFuture(body.biometricsOn, work.now, 'body.biometricsOn');
  await db.visaCase.update({
    where: { id: visaCase.id },
    data: {
      coeNumber: pick(body.coe, (coe) => coe.number),
      courseStartsOn: pick(body.coe, (coe) => coe.courseStartsOn),
      courseEndsOn: pick(body.coe, (coe) => coe.courseEndsOn),
      oshcProviderName: pick(body.oshc, (oshc) => oshc.providerName),
      oshcStartsOn: pick(body.oshc, (oshc) => oshc.startsOn),
      oshcEndsOn: pick(body.oshc, (oshc) => oshc.endsOn),
      healthExaminationSealed: pick(body.healthExamination, (health) =>
        seal(work, HEALTH_FIELD, health),
      ),
      biometricsOn: body.biometricsOn,
    },
    select: { id: true },
  });
  return { visaCaseId: visaCase.id, studentId: visaCase.studentId };
}

// ---------- Stage moves ----------

/** The fields a move writes besides the stage. */
interface MoveData {
  lodgedOn?: string;
  lodgementReference?: string;
  furtherInformationDueOn?: string;
  furtherInformationTaskId?: string;
  grantedOn?: string;
  visaExpiresOn?: string;
  grantConditions?: string | null;
  refusalSealed?: string;
}

async function lodgementData(
  work: VisaWork,
  visaCase: VisaCaseCore,
  body: Extract<ChangeVisaStageBody, { stage: 'lodged' }>,
): Promise<MoveData> {
  if (body.lodgement) {
    assertNotInFuture(body.lodgement.lodgedOn, work.now, 'body.lodgement.lodgedOn');
    return { lodgedOn: body.lodgement.lodgedOn, lodgementReference: body.lodgement.reference };
  }
  const recorded = await work.db.visaCase.findUniqueOrThrow({
    where: { id: visaCase.id },
    select: { lodgedOn: true },
  });
  if (recorded.lodgedOn !== null) return {};
  throw new AppError('invalid_input', 'Record the lodgement date and reference', {
    issues: [{ path: 'body.lodgement', message: 'Required when the case is first lodged' }],
  });
}

/**
 * The person a request-for-information task goes to: the case's
 * documentation officer, or the counsellor when there is none (or they are no
 * longer active), or the person recording it.
 */
async function furtherInformationAssignee(work: VisaWork, visaCase: VisaCaseCore) {
  const candidates = [visaCase.documentationOfficerMemberId, visaCase.counsellorMemberId].filter(
    (id): id is string => id !== null,
  );
  const active =
    candidates.length === 0
      ? []
      : await work.db.membership.findMany({
          where: { id: { in: candidates }, status: 'active' },
          select: { id: true },
        });
  const activeIds = new Set(active.map((member) => member.id));
  return candidates.find((id) => activeIds.has(id)) ?? work.memberId;
}

async function furtherInformationData(
  work: VisaWork,
  visaCase: VisaCaseCore,
  dueOn: string,
): Promise<MoveData> {
  const { taskId } = await createTask(work.db, work.actor, work.memberId, {
    title: FURTHER_INFORMATION_TASK_TITLE,
    dueAt: `${dueOn}T00:00:00.000Z`,
    assigneeMemberId: await furtherInformationAssignee(work, visaCase),
    studentId: visaCase.studentId,
  });
  return { furtherInformationDueOn: dueOn, furtherInformationTaskId: taskId };
}

async function moveData(
  work: VisaWork,
  visaCase: VisaCaseCore,
  body: ChangeVisaStageBody,
): Promise<MoveData> {
  switch (body.stage) {
    case 'lodged':
      return lodgementData(work, visaCase, body);
    case 'further_information_requested':
      return furtherInformationData(work, visaCase, body.dueOn);
    case 'granted':
      assertNotInFuture(body.grantedOn, work.now, 'body.grantedOn');
      return {
        grantedOn: body.grantedOn,
        visaExpiresOn: body.visaExpiresOn,
        grantConditions: body.conditions ?? null,
      };
    case 'refused':
      assertNotInFuture(body.decidedOn, work.now, 'body.decidedOn');
      return {
        refusalSealed: seal(work, REFUSAL_FIELD, {
          decidedOn: body.decidedOn,
          categories: body.categories,
        }),
      };
    case 'evidence_gathering':
    case 'oshc_arranged':
    case 'health_examination':
    case 'biometrics':
    case 'ready_to_lodge':
    case 'withdrawn':
      return {};
  }
}

async function assertSignOff(work: VisaWork, visaCase: VisaCaseCore): Promise<void> {
  if (!can(work.actor.role, 'visa.sign_off')) {
    throw new AppError('forbidden', 'Only a documentation officer or a manager signs off a file');
  }
  const records = await work.db.visaCase.findUniqueOrThrow({
    where: { id: visaCase.id },
    select: {
      id: true,
      studentId: true,
      destinationCountry: true,
      oshcProviderName: true,
      healthExaminationSealed: true,
      biometricsOn: true,
    },
  });
  const closed = await lodgeGates(work.db, work.packs, records);
  if (closed.length === 0) return;
  throw new AppError('conflict', 'This file needs a step a named person has not completed yet', {
    issues: closed.map((gate) => ({ path: 'visa_gate', message: gate })),
    logContext: { visaCaseId: visaCase.id, gates: closed.join(',') },
  });
}

/**
 * Moves a visa case to another stage, through VISA_STAGE_MACHINE only, and
 * records the move with what it carries: the lodgement, the request for
 * information (and a task for it), the grant or the refusal (sealed).
 * Ready to lodge is the sign-off: it checks every lodge gate. The write is
 * conditional on the stage read, so two people moving the same case at once
 * cannot both succeed. A closed case frees the student for a new one.
 *
 * @throws AppError not_found outside scope; forbidden for a move the table does not give the
 *   role; conflict for a closed gate or a stage changed meanwhile; invalid_input for a missing
 *   lodgement or a date in the future
 */
export async function changeVisaStage(
  work: VisaWork,
  request: { visaCaseId: string; body: ChangeVisaStageBody },
): Promise<{ visaCaseId: string; studentId: string }> {
  const { db, actor } = work;
  const { body } = request;
  const visaCase = await loadVisibleVisaCase(db, actor, work.memberId, request.visaCaseId);
  if (!canMoveStage(VISA_STAGE_MACHINE, visaCase.stage, body.stage, actor.role)) {
    throw new AppError('forbidden', 'This stage change is not allowed', {
      logContext: { visaCaseId: visaCase.id, from: visaCase.stage, to: body.stage },
    });
  }
  if (body.stage === 'ready_to_lodge') await assertSignOff(work, visaCase);
  const data = await moveData(work, visaCase, body);
  const moved = await db.visaCase.updateMany({
    where: { id: visaCase.id, stage: visaCase.stage },
    data: {
      ...data,
      stage: body.stage,
      stageChangedAt: work.now,
      ...(isClosed(body.stage) ? { studentSlot: visaCase.id } : {}),
    },
  });
  if (moved.count !== 1) {
    throw new AppError(
      'conflict',
      'This visa case’s stage changed meanwhile. Reload and try again',
      {
        logContext: { visaCaseId: visaCase.id },
      },
    );
  }
  await db.visaStageChange.create({
    data: {
      orgId: actor.orgId,
      visaCaseId: visaCase.id,
      studentId: visaCase.studentId,
      fromStage: visaCase.stage,
      toStage: body.stage,
      changedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { visaCaseId: visaCase.id, studentId: visaCase.studentId };
}

// ---------- Reveals ----------

/**
 * The health examination in clear. The route that calls this writes an
 * audit event in the same transaction.
 *
 * @throws AppError not_found outside scope
 */
export async function revealHealthExamination(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  fieldKey: FieldKey,
  visaCaseId: string,
) {
  const visaCase = await loadVisibleVisaCase(db, actor, actorMemberId, visaCaseId);
  const row = await db.visaCase.findUniqueOrThrow({
    where: { id: visaCase.id },
    select: { healthExaminationSealed: true },
  });
  return {
    visaCaseId: visaCase.id,
    healthExamination:
      row.healthExaminationSealed === null
        ? null
        : open(
            fieldKey,
            actor.orgId,
            HEALTH_FIELD,
            row.healthExaminationSealed,
            SealedHealthSchema,
          ),
  };
}

/**
 * The refusal in clear: decision date and categories. The route that calls
 * this writes an audit event in the same transaction.
 *
 * @throws AppError not_found outside scope
 */
export async function revealRefusal(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  fieldKey: FieldKey,
  visaCaseId: string,
) {
  const visaCase = await loadVisibleVisaCase(db, actor, actorMemberId, visaCaseId);
  const row = await db.visaCase.findUniqueOrThrow({
    where: { id: visaCase.id },
    select: { refusalSealed: true },
  });
  return {
    visaCaseId: visaCase.id,
    refusal:
      row.refusalSealed === null
        ? null
        : open(fieldKey, actor.orgId, REFUSAL_FIELD, row.refusalSealed, SealedRefusalSchema),
  };
}
