import { complianceDateStatus, daysFromTo, utcDateOf, type PageQuery } from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import { z } from 'zod';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { assertIdCursor } from '../students';
import {
  assertNotFuture,
  branchIdScope,
  changedMeanwhile,
  loadScopedBranch,
  OPEN_BRANCH,
  pageFrom,
  type ComplianceWork,
} from './compliance-work';

/**
 * Licences and security deposits per office (Release 1 plan, area 7). One
 * current record of each per branch, held by `currentSlot` (the branch ID
 * while current, the record's own ID once replaced; unique), so two current
 * ones cannot exist even when two people record at once. Recording one for a
 * branch that has one is a renewal: the old one stays as history.
 *
 * No regulatory figure is read as a requirement. The pack's deposit amount is
 * shown beside the consultancy's record with its source and confidence.
 */

/** The source pack for every organisation in Release 1 (`.rstack/plans/release-1.md`, area 2). */
const SOURCE_PACK_CODE = 'np';
const DEPOSIT_FIGURE_CODE = 'np.deposit.amount';
const DEPOSIT_CURRENCY = 'NPR';

const LICENCE_FIELDS = {
  id: true,
  branchId: true,
  number: true,
  issuingBody: true,
  issuedOn: true,
  expiresOn: true,
  replacedAt: true,
  recordedByMemberId: true,
  createdAt: true,
} as const;

const DEPOSIT_FIELDS = {
  id: true,
  branchId: true,
  form: true,
  bank: true,
  reference: true,
  amountMinor: true,
  currency: true,
  depositedOn: true,
  expiresOn: true,
  replacedAt: true,
  recordedByMemberId: true,
  createdAt: true,
} as const;

interface LicenceRow {
  id: string;
  branchId: string;
  number: string;
  issuingBody: string;
  issuedOn: string;
  expiresOn: string;
  replacedAt: Date | null;
  recordedByMemberId: string;
  createdAt: Date;
}

interface DepositRow {
  id: string;
  branchId: string;
  form: 'cash_deposit' | 'bank_guarantee';
  bank: string;
  reference: string;
  amountMinor: number;
  currency: string;
  depositedOn: string;
  expiresOn: string | null;
  replacedAt: Date | null;
  recordedByMemberId: string;
  createdAt: Date;
}

function toLicence(row: LicenceRow, names: MemberNames) {
  return {
    ...row,
    replacedAt: row.replacedAt?.toISOString() ?? null,
    recordedBy: memberRef(names, row.recordedByMemberId),
    createdAt: row.createdAt.toISOString(),
  };
}

function toDeposit(row: DepositRow, names: MemberNames) {
  return {
    ...row,
    replacedAt: row.replacedAt?.toISOString() ?? null,
    recordedBy: memberRef(names, row.recordedByMemberId),
    createdAt: row.createdAt.toISOString(),
  };
}

function assertEndsAfterStart(start: string, end: string | null, path: string): void {
  if (end !== null && daysFromTo(start, end) <= 0) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path, message: 'The expiry date must be after the start date' }],
    });
  }
}

/**
 * The current licence and deposit of each office in the person's scope, with
 * where each stands today. Closed offices are left out.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listBranchCompliance(work: ComplianceWork, page: PageQuery) {
  assertIdCursor(page.cursor);
  const scope = branchIdScope(work.actor);
  const branches = await work.db.branch.findMany({
    where: {
      AND: [
        OPEN_BRANCH,
        scope ? { id: scope } : {},
        page.cursor ? { id: { gt: page.cursor } } : {},
      ],
    },
    orderBy: { id: 'asc' },
    take: page.limit + 1,
    select: { id: true, name: true },
  });
  const branchIds = branches.slice(0, page.limit).map((branch) => branch.id);
  const [licences, deposits] = await Promise.all([
    work.db.branchLicence.findMany({
      where: { currentSlot: { in: branchIds } },
      select: LICENCE_FIELDS,
    }),
    work.db.branchDeposit.findMany({
      where: { currentSlot: { in: branchIds } },
      select: DEPOSIT_FIELDS,
    }),
  ]);
  const names = await loadMemberNames(work.db, [
    ...licences.map((row) => row.recordedByMemberId),
    ...deposits.map((row) => row.recordedByMemberId),
  ]);
  const licenceOf = new Map(licences.map((row) => [row.branchId, row]));
  const depositOf = new Map(deposits.map((row) => [row.branchId, row]));
  const today = utcDateOf(work.now);
  return pageFrom(branches, page.limit, (branch) => {
    const licence = licenceOf.get(branch.id) ?? null;
    const deposit = depositOf.get(branch.id) ?? null;
    return {
      branch,
      licence: licence ? toLicence(licence, names) : null,
      licenceStatus: complianceDateStatus(licence, today),
      deposit: deposit ? toDeposit(deposit, names) : null,
      depositStatus: complianceDateStatus(deposit, today),
    };
  });
}

/**
 * One office's licences, newest first: the current one and the history.
 *
 * @throws AppError not_found for an office outside scope; invalid_input for a bad cursor
 */
export async function listLicenceHistory(work: ComplianceWork, branchId: string, page: PageQuery) {
  assertIdCursor(page.cursor);
  const branch = await loadScopedBranch(work, branchId);
  const rows = await work.db.branchLicence.findMany({
    where: { branchId: branch.id, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: LICENCE_FIELDS,
  });
  const names = await loadMemberNames(
    work.db,
    rows.map((row) => row.recordedByMemberId),
  );
  return pageFrom(rows, page.limit, (row) => toLicence(row, names));
}

/** One office's deposits, newest first. */
export async function listDepositHistory(work: ComplianceWork, branchId: string, page: PageQuery) {
  assertIdCursor(page.cursor);
  const branch = await loadScopedBranch(work, branchId);
  const rows = await work.db.branchDeposit.findMany({
    where: { branchId: branch.id, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: DEPOSIT_FIELDS,
  });
  const names = await loadMemberNames(
    work.db,
    rows.map((row) => row.recordedByMemberId),
  );
  return pageFrom(rows, page.limit, (row) => toDeposit(row, names));
}

export interface LicenceInput {
  number: string;
  issuingBody: string;
  issuedOn: string;
  expiresOn: string;
}

/**
 * Records an office's licence. If the office has one, it is replaced (a
 * renewal) and kept as history, in the same transaction.
 *
 * @throws AppError not_found for a closed office or one outside scope;
 *   invalid_input for an issue date in the future; conflict when another person recorded one meanwhile
 */
export async function recordLicence(
  work: ComplianceWork,
  branchId: string,
  body: LicenceInput,
): Promise<{ licenceId: string }> {
  const branch = await loadScopedBranch(work, branchId, { open: true });
  assertNotFuture(body.issuedOn, utcDateOf(work.now), 'body.issuedOn');
  const current = await work.db.branchLicence.findFirst({
    where: { currentSlot: branch.id },
    select: { id: true },
  });
  if (current) {
    // Frees the slot first; conditional, so two renewals at once cannot both replace it.
    const freed = await work.db.branchLicence.updateMany({
      where: { id: current.id, currentSlot: branch.id },
      data: { currentSlot: current.id, replacedAt: work.now },
    });
    if (freed.count !== 1) throw changedMeanwhile('licence', current.id);
  }
  const created = await work.db.branchLicence.create({
    data: {
      orgId: work.actor.orgId,
      branchId: branch.id,
      ...body,
      currentSlot: branch.id,
      replacedAt: null,
      replacedByLicenceId: null,
      recordedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  if (current) {
    await work.db.branchLicence.update({
      where: { id: current.id },
      data: { replacedByLicenceId: created.id },
      select: { id: true },
    });
  }
  return { licenceId: created.id };
}

/**
 * Corrects the current licence of an office. A replaced licence is history and
 * is not changed. Reminders follow the expiry date: a corrected date gets its own.
 *
 * @throws AppError not_found outside scope; conflict for a replaced licence;
 *   invalid_input for dates out of order or an issue date in the future
 */
export async function updateLicence(
  work: ComplianceWork,
  licenceId: string,
  body: Partial<LicenceInput>,
): Promise<{ licenceId: string }> {
  const scope = branchIdScope(work.actor);
  const licence = await work.db.branchLicence.findFirst({
    where: { id: licenceId, ...(scope ? { branchId: scope } : {}) },
    select: { id: true, branchId: true, currentSlot: true, issuedOn: true, expiresOn: true },
  });
  if (!licence) throw notFound('Licence', { licenceId });
  if (licence.currentSlot !== licence.branchId) {
    throw new AppError('conflict', 'A replaced licence is history and cannot be changed', {
      logContext: { licenceId },
    });
  }
  const issuedOn = body.issuedOn ?? licence.issuedOn;
  assertNotFuture(issuedOn, utcDateOf(work.now), 'body.issuedOn');
  assertEndsAfterStart(issuedOn, body.expiresOn ?? licence.expiresOn, 'body.expiresOn');
  const updated = await work.db.branchLicence.updateMany({
    where: { id: licence.id, currentSlot: licence.branchId },
    data: body,
  });
  if (updated.count !== 1) throw changedMeanwhile('licence', licence.id);
  return { licenceId: licence.id };
}

export interface DepositInput {
  form: 'cash_deposit' | 'bank_guarantee';
  bank: string;
  reference: string;
  amountMinor: number;
  depositedOn: string;
  expiresOn?: string | null | undefined;
}

/**
 * Records an office's security deposit, replacing the current one if any.
 *
 * @throws AppError as recordLicence
 */
export async function recordDeposit(
  work: ComplianceWork,
  branchId: string,
  body: DepositInput,
): Promise<{ depositId: string }> {
  const branch = await loadScopedBranch(work, branchId, { open: true });
  assertNotFuture(body.depositedOn, utcDateOf(work.now), 'body.depositedOn');
  const current = await work.db.branchDeposit.findFirst({
    where: { currentSlot: branch.id },
    select: { id: true },
  });
  if (current) {
    const freed = await work.db.branchDeposit.updateMany({
      where: { id: current.id, currentSlot: branch.id },
      data: { currentSlot: current.id, replacedAt: work.now },
    });
    if (freed.count !== 1) throw changedMeanwhile('deposit', current.id);
  }
  const created = await work.db.branchDeposit.create({
    data: {
      orgId: work.actor.orgId,
      branchId: branch.id,
      form: body.form,
      bank: body.bank,
      reference: body.reference,
      amountMinor: body.amountMinor,
      currency: DEPOSIT_CURRENCY,
      depositedOn: body.depositedOn,
      expiresOn: body.expiresOn ?? null,
      currentSlot: branch.id,
      replacedAt: null,
      replacedByDepositId: null,
      recordedByMemberId: work.memberId,
    },
    select: { id: true },
  });
  if (current) {
    await work.db.branchDeposit.update({
      where: { id: current.id },
      data: { replacedByDepositId: created.id },
      select: { id: true },
    });
  }
  return { depositId: created.id };
}

/**
 * Corrects the current deposit of an office. `expiresOn: null` clears the expiry.
 *
 * @throws AppError as updateLicence
 */
export async function updateDeposit(
  work: ComplianceWork,
  depositId: string,
  body: Partial<DepositInput>,
): Promise<{ depositId: string }> {
  const scope = branchIdScope(work.actor);
  const deposit = await work.db.branchDeposit.findFirst({
    where: { id: depositId, ...(scope ? { branchId: scope } : {}) },
    select: { id: true, branchId: true, currentSlot: true, depositedOn: true, expiresOn: true },
  });
  if (!deposit) throw notFound('Deposit', { depositId });
  if (deposit.currentSlot !== deposit.branchId) {
    throw new AppError('conflict', 'A replaced deposit is history and cannot be changed', {
      logContext: { depositId },
    });
  }
  const depositedOn = body.depositedOn ?? deposit.depositedOn;
  assertNotFuture(depositedOn, utcDateOf(work.now), 'body.depositedOn');
  const expiresOn = body.expiresOn === undefined ? deposit.expiresOn : body.expiresOn;
  assertEndsAfterStart(depositedOn, expiresOn, 'body.expiresOn');
  const updated = await work.db.branchDeposit.updateMany({
    where: { id: deposit.id, currentSlot: deposit.branchId },
    data: body,
  });
  if (updated.count !== 1) throw changedMeanwhile('deposit', deposit.id);
  return { depositId: deposit.id };
}

const MoneyFigureSchema = z.object({
  kind: z.literal('money'),
  amount_minor: z.number(),
  currency: z.string(),
});

/**
 * The deposit the regulator asks per office, from the source pack, with its
 * source, confidence and the pack's review date. The amount is null when the
 * pack has no settled figure (sources disagree), never a guess.
 *
 * @throws Error when the source pack is not loaded: start-up already refuses that
 */
export function depositRequirement(packs: PackLibrary) {
  const pack = packs.countries.get(SOURCE_PACK_CODE);
  if (!pack) throw new Error(`No pack ${SOURCE_PACK_CODE}`);
  const figure = pack.figures.find((candidate) => candidate.code === DEPOSIT_FIGURE_CODE);
  const money = MoneyFigureSchema.safeParse(figure?.value);
  return {
    figureCode: DEPOSIT_FIGURE_CODE,
    labelEn: figure?.label_en ?? null,
    amountMinor: money.success ? money.data.amount_minor : null,
    currency: money.success ? money.data.currency : null,
    per: figure?.per ?? null,
    sourceIds: figure ? [...figure.source_ids] : [],
    retrievedOn: figure?.retrieved_on ?? null,
    confidence: figure?.confidence ?? null,
    noteEn: figure?.note_en ?? null,
    packCode: pack.manifest.code,
    packVersion: pack.manifest.version,
    packNextReview: pack.manifest.next_review,
  };
}
