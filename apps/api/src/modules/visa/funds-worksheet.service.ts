import {
  calculateFunds,
  FUNDS_CURRENCIES,
  FUNDS_FAMILY_RULE_CODE,
  FUNDS_FIGURE_CODES,
  FUNDS_STATUSES,
  FUNDS_COMPONENTS,
  VISA_PREPARATION_STAGES,
  type FundsFigure,
  type FundsFigureKey,
  type FundsStatus,
  type FundsWorksheet,
  type SaveFundsWorksheetBody,
  type VisaLodgeGate,
  type VisaStage,
} from '@aos/shared';
import type { CountryPack, PackLibrary } from '@aos/shared/packs';
import * as z from 'zod';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { openField, sealField, type FieldKey } from '../../platform/field-encryption';
import { loadMemberNames, memberRef } from '../members';
import { loadVisibleVisaCase } from './visa-scope';
import { destinationPack, type VisaWork } from './visa-work';

/**
 * The funds worksheet of a visa case (`docs/03-workflows.md`, step 8). The
 * sums are `calculateFunds` in @aos/shared. Every amount a person enters is
 * sensitive: the counts, amounts, evidence lines, rate and result are sealed
 * together, and reading them is an audited route.
 */

const WORKSHEET_MODEL = 'FundsWorksheet';
const AMOUNTS_FIELD = 'amounts';
const FIGURE_KEYS = Object.keys(FUNDS_FIGURE_CODES) as FundsFigureKey[];

/**
 * Stages at which the worksheet may be saved: preparation, and a request for
 * further information (financial capacity is a common request). A signed-off
 * or lodged file keeps the worksheet it was signed off with.
 */
const WORKSHEET_OPEN_STAGES: readonly VisaStage[] = [
  ...VISA_PREPARATION_STAGES,
  'further_information_requested',
];

const SealedAmountsSchema = z.object({
  partnerCount: z.number().int(),
  childCount: z.number().int(),
  tuitionFirstYearAudMinor: z.number().int(),
  travelAudMinor: z.number().int(),
  evidence: z.array(
    z.object({
      documentId: z.string(),
      amountMinor: z.number().int(),
      currency: z.enum(FUNDS_CURRENCIES),
    }),
  ),
  exchangeRate: z.nullable(z.object({ nprMinorPerAud: z.number().int(), ratedOn: z.string() })),
  result: z.object({
    required: z.object({
      components: z.array(
        z.object({ component: z.enum(FUNDS_COMPONENTS), amountMinor: z.number().int() }),
      ),
      totalAudMinor: z.number().int(),
    }),
    evidence: z.object({
      audMinor: z.number().int(),
      nprMinor: z.number().int(),
      nprAsAudMinor: z.nullable(z.number().int()),
      totalAudMinor: z.nullable(z.number().int()),
    }),
    shortfallAudMinor: z.nullable(z.number().int()),
    status: z.enum(FUNDS_STATUSES),
  }),
});
type SealedAmounts = z.infer<typeof SealedAmountsSchema>;

/**
 * The pack figures the worksheet uses, with their sources.
 *
 * @throws AppError conflict when a figure has no single value (its sources disagree) or is
 *   not an amount: a person cannot fill that gap, the pack must be fixed
 */
function packFigures(pack: CountryPack): FundsFigure[] {
  return FIGURE_KEYS.map((key) => {
    const code = FUNDS_FIGURE_CODES[key];
    const figure = pack.figures.find((candidate) => candidate.code === code);
    if (figure?.value?.kind !== 'money') {
      throw new AppError('conflict', 'The country pack has no single amount for a living cost', {
        issues: [{ path: 'pack_figure', message: code }],
        logContext: { packCode: pack.manifest.code, figure: code },
      });
    }
    return {
      key,
      code,
      labelEn: figure.label_en,
      amountMinor: figure.value.amount_minor,
      currency: figure.value.currency,
      sourceIds: [...figure.source_ids],
      retrievedOn: figure.retrieved_on,
      confidence: figure.confidence,
      noteEn: figure.note_en ?? null,
    };
  });
}

function familyRule(pack: CountryPack): FundsWorksheet['current']['familyRule'] {
  const rule = pack.applicationRules.find((candidate) => candidate.code === FUNDS_FAMILY_RULE_CODE);
  if (!rule) throw new Error(`Pack ${pack.manifest.code} has no rule ${FUNDS_FAMILY_RULE_CODE}`);
  return {
    code: rule.code,
    ruleEn: rule.rule_en,
    behaviourEn: rule.behaviour_en ?? null,
    sourceIds: [...rule.source_ids],
    retrievedOn: rule.retrieved_on,
    confidence: rule.confidence,
    noteEn: rule.note_en ?? null,
  };
}

function figureAmounts(figures: readonly FundsFigure[]) {
  const byKey = new Map(figures.map((figure) => [figure.key, figure]));
  const amountOf = (key: FundsFigureKey) => {
    const figure = byKey.get(key);
    if (!figure) throw new Error(`Funds figure ${key} missing`);
    return { amountMinor: figure.amountMinor, currency: figure.currency };
  };
  return { student: amountOf('student'), partner: amountOf('partner'), child: amountOf('child') };
}

function asFigureKey(value: string): FundsFigureKey {
  const key = FIGURE_KEYS.find((candidate) => candidate === value);
  if (!key) throw new Error('Stored funds figure has an unknown key');
  return key;
}

/**
 * Checks that every evidence document is an approved, current document of
 * this student, loaded through the tenant client. An ID from the request is
 * a claim, not proof.
 *
 * @throws AppError not_found when any document is not one
 */
async function assertApprovedEvidence(
  db: TenantTransaction,
  studentId: string,
  documentIds: readonly string[],
): Promise<void> {
  if (documentIds.length === 0) return;
  const approved = await db.document.count({
    where: approvedDocumentsOf(studentId, documentIds),
  });
  if (approved !== documentIds.length) throw notFound('Document', { studentId });
}

function approvedDocumentsOf(studentId: string, documentIds: readonly string[]) {
  return {
    id: { in: [...documentIds] },
    studentId,
    purpose: 'checklist' as const,
    status: 'current' as const,
    decision: 'approved' as const,
  };
}

/**
 * The worksheet: what a save would use now (pack figures and the family
 * rule, with their sources) and the last saved worksheet in clear. The route
 * that calls this writes an audit event in the same transaction.
 *
 * @throws AppError not_found outside scope
 */
export async function readFundsWorksheet(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { visaCaseId: string; packs: PackLibrary; fieldKey: FieldKey },
): Promise<FundsWorksheet> {
  const visaCase = await loadVisibleVisaCase(db, actor, actorMemberId, request.visaCaseId);
  const destination = await db.visaCase.findUniqueOrThrow({
    where: { id: visaCase.id },
    select: { destinationCountry: true },
  });
  const pack = destinationPack(request.packs, destination.destinationCountry);
  const worksheet = await db.fundsWorksheet.findFirst({
    where: { visaCaseId: visaCase.id },
    select: {
      packCode: true,
      packVersion: true,
      figures: true,
      amountsSealed: true,
      savedByMemberId: true,
      savedAt: true,
    },
  });
  const { manifest } = pack;
  const current = {
    pack: {
      code: manifest.code,
      version: manifest.version,
      status: manifest.status,
      nextReview: manifest.next_review,
    },
    figures: packFigures(pack),
    familyRule: familyRule(pack),
  };
  if (!worksheet) return { visaCaseId: visaCase.id, current, saved: null };
  const amounts = openAmounts(request.fieldKey, actor.orgId, worksheet.amountsSealed);
  const names = await loadMemberNames(db, [worksheet.savedByMemberId]);
  return {
    visaCaseId: visaCase.id,
    current,
    saved: {
      pack: { code: worksheet.packCode, version: worksheet.packVersion },
      figures: worksheet.figures.map((figure) => ({ ...figure, key: asFigureKey(figure.key) })),
      ...amounts,
      savedBy: memberRef(names, worksheet.savedByMemberId),
      savedAt: worksheet.savedAt.toISOString(),
    },
  };
}

function openAmounts(fieldKey: FieldKey, orgId: string, sealed: string): SealedAmounts {
  const text = openField(fieldKey, sealed, { orgId, model: WORKSHEET_MODEL, field: AMOUNTS_FIELD });
  return SealedAmountsSchema.parse(JSON.parse(text));
}

/**
 * Saves the worksheet with the destination pack's current figures, replacing
 * the last one. The pack version and figures are kept with it, so a later
 * pack change shows as `funds_pack_changed` on the lodge gate.
 *
 * @throws AppError not_found outside scope or for evidence that is not an approved document of
 *   this student; conflict at a stage that keeps its worksheet, or when the pack has no single
 *   living-cost amount
 */
export async function saveFundsWorksheet(
  work: VisaWork,
  request: { visaCaseId: string; body: SaveFundsWorksheetBody },
): Promise<{ visaCaseId: string; status: FundsStatus }> {
  const { db, actor } = work;
  const { body } = request;
  const visaCase = await loadVisibleVisaCase(db, actor, work.memberId, request.visaCaseId);
  if (!WORKSHEET_OPEN_STAGES.includes(visaCase.stage)) {
    throw new AppError('conflict', 'The worksheet can change only while the file is prepared', {
      issues: [{ path: 'visa_stage', message: visaCase.stage }],
      logContext: { visaCaseId: visaCase.id },
    });
  }
  const documentIds = body.evidence.map((line) => line.documentId);
  await assertApprovedEvidence(db, visaCase.studentId, documentIds);
  const destination = await db.visaCase.findUniqueOrThrow({
    where: { id: visaCase.id },
    select: { destinationCountry: true },
  });
  const pack = destinationPack(work.packs, destination.destinationCountry);
  const figures = packFigures(pack);
  const calculation = calculateFunds({
    figures: figureAmounts(figures),
    partnerCount: body.partnerCount,
    childCount: body.childCount,
    tuitionFirstYearAudMinor: body.tuitionFirstYearAudMinor,
    travelAudMinor: body.travelAudMinor,
    evidence: body.evidence,
    exchangeRate: body.exchangeRate ?? null,
  });
  if (!calculation.ok) {
    throw new AppError('conflict', 'A living-cost figure in the country pack is not in AUD', {
      issues: [{ path: 'pack_figure', message: FUNDS_FIGURE_CODES[calculation.figure] }],
    });
  }
  const amounts: SealedAmounts = {
    partnerCount: body.partnerCount,
    childCount: body.childCount,
    tuitionFirstYearAudMinor: body.tuitionFirstYearAudMinor,
    travelAudMinor: body.travelAudMinor,
    evidence: body.evidence,
    exchangeRate: body.exchangeRate ?? null,
    result: calculation.result,
  };
  const data = {
    packCode: pack.manifest.code,
    packVersion: pack.manifest.version,
    figures,
    evidenceDocumentIds: documentIds,
    amountsSealed: sealField(work.fieldKey, JSON.stringify(amounts), {
      orgId: actor.orgId,
      model: WORKSHEET_MODEL,
      field: AMOUNTS_FIELD,
    }),
    fundsStatus: calculation.result.status,
    savedByMemberId: work.memberId,
    savedAt: work.now,
  };
  const existing = await db.fundsWorksheet.findFirst({
    where: { visaCaseId: visaCase.id },
    select: { id: true },
  });
  if (existing) {
    await db.fundsWorksheet.update({ where: { id: existing.id }, data, select: { id: true } });
  } else {
    await db.fundsWorksheet.create({
      data: { ...data, orgId: actor.orgId, visaCaseId: visaCase.id, studentId: visaCase.studentId },
      select: { id: true },
    });
  }
  return { visaCaseId: visaCase.id, status: calculation.result.status };
}

/**
 * The funds part of the ready-to-lodge gate, read without opening any
 * amount: a saved worksheet with a total and no shortfall, its evidence
 * documents still approved, and figures from the current pack version.
 *
 * @returns The closed funds gates
 */
export async function fundsLodgeGates(
  db: TenantTransaction,
  request: { visaCaseId: string; studentId: string; currentPackVersion: string },
): Promise<VisaLodgeGate[]> {
  const worksheet = await db.fundsWorksheet.findFirst({
    where: { visaCaseId: request.visaCaseId },
    select: { fundsStatus: true, packVersion: true, evidenceDocumentIds: true },
  });
  if (!worksheet) return ['funds_worksheet_missing'];
  const closed: VisaLodgeGate[] = [];
  if (worksheet.fundsStatus === 'rate_missing') closed.push('funds_rate_missing');
  if (worksheet.fundsStatus === 'shortfall') closed.push('funds_shortfall');
  if (worksheet.evidenceDocumentIds.length > 0) {
    const approved = await db.document.count({
      where: approvedDocumentsOf(request.studentId, worksheet.evidenceDocumentIds),
    });
    if (approved !== worksheet.evidenceDocumentIds.length) closed.push('funds_evidence_changed');
  }
  if (worksheet.packVersion !== request.currentPackVersion) closed.push('funds_pack_changed');
  return closed;
}
