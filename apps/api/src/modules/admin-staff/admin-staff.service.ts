import type { StaffListQuery, StaffMember } from '@aos/shared';
import type { AdminTransaction } from '../../platform/db/admin-client';

/**
 * One page of our own staff, oldest first. Credentials are never selected:
 * the admin client refuses it.
 *
 * @param db - The admin client
 * @param page - Cursor and limit
 */
export async function listStaff(
  db: AdminTransaction,
  page: StaffListQuery,
): Promise<{ items: StaffMember[]; nextCursor: string | null }> {
  const rows = await db.platformStaff.findMany({
    where: page.cursor ? { id: { gt: page.cursor } } : {},
    orderBy: { id: 'asc' },
    take: page.limit + 1,
    select: {
      id: true,
      name: true,
      email: true,
      roles: true,
      status: true,
      totpEnabledAt: true,
      createdAt: true,
    },
  });
  const pageRows = rows.slice(0, page.limit);
  return {
    items: pageRows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      roles: row.roles,
      status: row.status,
      twoFactorEnabled: row.totpEnabledAt !== null,
      createdAt: row.createdAt.toISOString(),
    })),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}
