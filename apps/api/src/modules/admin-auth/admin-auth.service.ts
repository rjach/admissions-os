import type { AdminSession } from '@aos/shared';
import type { AdminActor } from '../../platform/admin-auth/admin-session';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { AppError } from '../../platform/errors';

/**
 * Who is signed in to the admin portal.
 *
 * @param db - The admin client
 * @param actor - From the admin session resolver
 * @throws AppError unauthenticated when the staff record is gone
 */
export async function describeAdminSession(
  db: AdminTransaction,
  actor: AdminActor,
): Promise<AdminSession> {
  const staff = await db.platformStaff.findUnique({
    where: { id: actor.staffId },
    select: { id: true, name: true, email: true, roles: true },
  });
  if (!staff) throw new AppError('unauthenticated', 'Sign in to continue');
  return { staff };
}
