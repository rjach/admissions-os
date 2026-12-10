import {
  CLOSED_STUDENT_STAGES,
  CONVERTIBLE_LEAD_STAGES,
  ObjectIdSchema,
  type Branch,
  type CreateBranchBody,
  type OrganisationSettings,
  type PageQuery,
  type UpdateBranchBody,
  type UpdateOrganisationBody,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { findForbiddenWording } from '../ai';
import { OPEN_BRANCH } from '../members';

const PRISMA_UNIQUE_VIOLATION = 'P2002';
const BRANCH_NAME_TAKEN = 'Another branch already has this name';

/**
 * The organisation's settings: its trading name from the directory and the
 * owner's legal details from the tenant's own profile.
 *
 * @throws AppError not_found when the organisation record is missing
 */
export async function readOrganisationSettings(
  db: TenantTransaction,
  directory: DirectoryDb,
  actor: Actor,
): Promise<OrganisationSettings> {
  const organisation = await directory.organisation.findUnique({
    where: { id: actor.orgId },
    select: { id: true, name: true },
  });
  if (!organisation) throw notFound('Organisation', { orgId: actor.orgId });
  const profile = await db.organisationProfile.findFirst({
    select: { legalName: true, licenceNumber: true, vatNumber: true, paymentInstructions: true },
  });
  return {
    id: organisation.id,
    name: organisation.name,
    legalName: profile?.legalName ?? null,
    licenceNumber: profile?.licenceNumber ?? null,
    vatNumber: profile?.vatNumber ?? null,
    paymentInstructions: profile?.paymentInstructions ?? null,
  };
}

/**
 * How students pay the consultancy, as the owner wrote it in settings, for
 * the student portal's payments page.
 *
 * @returns The text, or null when the owner has not written any
 */
export async function readPaymentInstructions(db: TenantTransaction): Promise<string | null> {
  const profile = await db.organisationProfile.findFirst({
    select: { paymentInstructions: true },
  });
  return profile?.paymentInstructions ?? null;
}

/**
 * Refuses payment instructions with wording we never ship to a student: a
 * promised outcome, a prediction or a verdict on a document or person.
 *
 * @throws AppError invalid_input on `body.paymentInstructions`, never echoing the text
 */
function assertPermittedInstructions(text: string): void {
  const hit = findForbiddenWording(text);
  if (!hit) return;
  throw new AppError('invalid_input', 'The request is not valid', {
    issues: [
      {
        path: 'body.paymentInstructions',
        message:
          'Contains wording we never send: a promised outcome, an outcome prediction, or a judgement on whether a document or person is genuine',
      },
    ],
    logContext: { wordingCategory: hit.category },
  });
}

/**
 * Sets the legal name and licence number, and the VAT number and payment
 * instructions when they are sent (`null` clears them). One profile per organisation: the first save
 * creates it. Invoices already issued keep the VAT number they printed.
 *
 * @throws AppError invalid_input when the payment instructions fail the wording filter
 */
export async function updateOrganisationSettings(
  db: TenantTransaction,
  actor: Actor,
  body: UpdateOrganisationBody,
): Promise<{ organisationId: string }> {
  if (typeof body.paymentInstructions === 'string') {
    assertPermittedInstructions(body.paymentInstructions);
  }
  const existing = await db.organisationProfile.findFirst({ select: { id: true } });
  const data = {
    legalName: body.legalName,
    licenceNumber: body.licenceNumber,
    ...(body.vatNumber === undefined ? {} : { vatNumber: body.vatNumber }),
    ...(body.paymentInstructions === undefined
      ? {}
      : { paymentInstructions: body.paymentInstructions }),
  };
  if (existing) {
    await db.organisationProfile.update({ where: { id: existing.id }, data, select: { id: true } });
  } else {
    await db.organisationProfile.create({
      data: { ...data, orgId: actor.orgId },
      select: { id: true },
    });
  }
  return { organisationId: actor.orgId };
}

const BRANCH_FIELDS = { id: true, name: true, address: true, closedAt: true } as const;

function toBranch(row: {
  id: string;
  name: string;
  address: string | null;
  closedAt: Date | null;
}): Branch {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    status: row.closedAt ? 'closed' : 'open',
  };
}

/**
 * One page of the organisation's branches, oldest first, closed ones included.
 *
 * @throws AppError invalid_input for a cursor that is not a branch ID
 */
export async function listBranches(
  db: TenantTransaction,
  page: PageQuery,
): Promise<{ items: Branch[]; nextCursor: string | null }> {
  if (page.cursor !== undefined && !ObjectIdSchema.safeParse(page.cursor).success) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [{ path: 'query.cursor', message: 'Expected a cursor from a previous page' }],
    });
  }
  const rows = await db.branch.findMany({
    where: page.cursor ? { id: { gt: page.cursor } } : {},
    orderBy: { id: 'asc' },
    take: page.limit + 1,
    select: BRANCH_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  return {
    items: pageRows.map(toBranch),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === PRISMA_UNIQUE_VIOLATION
  );
}

async function assertNameFree(
  db: TenantTransaction,
  name: string,
  exceptBranchId?: string,
): Promise<void> {
  const clash = await db.branch.findFirst({
    where: { name, ...(exceptBranchId ? { id: { not: exceptBranchId } } : {}) },
    select: { id: true },
  });
  if (clash) throw new AppError('conflict', BRANCH_NAME_TAKEN);
}

/**
 * Opens a new branch.
 *
 * @throws AppError conflict when another branch has the name
 */
export async function createBranch(
  db: TenantTransaction,
  actor: Actor,
  body: CreateBranchBody,
): Promise<{ branchId: string }> {
  await assertNameFree(db, body.name);
  try {
    const branch = await db.branch.create({
      data: { orgId: actor.orgId, name: body.name, address: body.address ?? null },
      select: { id: true },
    });
    return { branchId: branch.id };
  } catch (error) {
    // Two creates at once can both pass the check; the unique index decides.
    if (isUniqueViolation(error)) throw new AppError('conflict', BRANCH_NAME_TAKEN);
    throw error;
  }
}

async function loadBranch(db: TenantTransaction, branchId: string) {
  const branch = await db.branch.findUnique({
    where: { id: branchId },
    select: BRANCH_FIELDS,
  });
  if (!branch) throw notFound('Branch', { branchId });
  return branch;
}

/**
 * Renames a branch or changes its address.
 *
 * @throws AppError not_found for a branch outside the organisation; conflict for a name in use
 */
export async function updateBranch(
  db: TenantTransaction,
  branchId: string,
  body: UpdateBranchBody,
): Promise<{ branchId: string }> {
  const branch = await loadBranch(db, branchId);
  if (body.name !== undefined) await assertNameFree(db, body.name, branch.id);
  await db.branch.update({
    where: { id: branch.id },
    data: {
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.address === undefined ? {} : { address: body.address }),
    },
    select: { id: true },
  });
  return { branchId: branch.id };
}

/**
 * Closes a branch. Branches are never deleted: records and the audit log keep
 * pointing at them. A branch with active students, open leads or members
 * still working in it cannot close until they are moved.
 *
 * @throws AppError not_found for a branch outside the organisation; conflict when
 *   it is already closed or still has work in it
 */
export async function closeBranch(
  db: TenantTransaction,
  branchId: string,
  now: Date,
): Promise<{ branchId: string }> {
  const branch = await loadBranch(db, branchId);
  if (branch.closedAt) throw new AppError('conflict', 'This branch is already closed');
  const students = await db.student.count({
    where: { branchId: branch.id, stage: { notIn: [...CLOSED_STUDENT_STAGES] } },
  });
  const leads = await db.lead.count({
    where: { branchId: branch.id, stage: { in: [...CONVERTIBLE_LEAD_STAGES] } },
  });
  const members = await db.membership.count({
    where: { branchIds: { has: branch.id }, status: { not: 'deactivated' } },
  });
  if (students + leads + members > 0) {
    throw new AppError(
      'conflict',
      'Move this branch’s active students, open leads and staff to another branch first',
      { logContext: { branchId: branch.id } },
    );
  }
  await db.branch.update({
    where: { id: branch.id },
    data: { closedAt: now },
    select: { id: true },
  });
  return { branchId: branch.id };
}

/**
 * Checks that a branch exists, is open, and that the actor works in it.
 * Owners work in every branch.
 *
 * @throws AppError not_found for a branch outside the organisation, closed, or outside the actor's branches
 */
export async function assertUsableBranch(
  db: TenantTransaction,
  actor: Actor,
  branchId: string,
): Promise<void> {
  if (actor.role !== 'owner' && !actor.branchIds.includes(branchId)) {
    throw notFound('Branch', { branchId });
  }
  const branch = await db.branch.findFirst({
    where: { id: branchId, ...OPEN_BRANCH },
    select: { id: true },
  });
  if (!branch) throw notFound('Branch', { branchId });
}
