import type { FeeIssuer } from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { DirectoryDb, TenantTransaction } from '../../platform/db/database';
import { notFound } from '../../platform/errors';

/**
 * The organisation and office printed on an invoice or a receipt: trading
 * name (directory), legal name and licence number (the tenant's profile),
 * the VAT number the invoice was issued with, and the branch's name.
 *
 * @param vatNumber - The VAT number stored on the invoice when it was issued
 * @throws AppError not_found when the organisation record is missing
 */
export async function loadIssuer(
  db: TenantTransaction,
  directory: DirectoryDb,
  actor: Actor,
  record: { branchId: string; vatNumber: string | null },
): Promise<FeeIssuer> {
  const organisation = await directory.organisation.findUnique({
    where: { id: actor.orgId },
    select: { name: true },
  });
  if (!organisation) throw notFound('Organisation', { orgId: actor.orgId });
  const profile = await db.organisationProfile.findFirst({
    select: { legalName: true, licenceNumber: true },
  });
  const branch = await db.branch.findUnique({
    where: { id: record.branchId },
    select: { id: true, name: true },
  });
  return {
    name: organisation.name,
    legalName: profile?.legalName ?? null,
    licenceNumber: profile?.licenceNumber ?? null,
    vatNumber: record.vatNumber,
    branch: branch ?? { id: record.branchId, name: '' },
  };
}
