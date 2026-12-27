import type { AdminAuthTransaction } from '../db/admin-client';
import type { FieldKey } from '../field-encryption';
import { enqueuePlatformEmail } from './email-outbox';
import { adminSignInAlertEmail } from './resend-email';

/**
 * Tells every active platform owner that an admin completed two-factor sign-in.
 * Reads through the admin client: the sign-in client may not list staff.
 * A refused or unconfirmed send is reported by the sender itself.
 */
export function createAdminSignInAlert(fieldKey: FieldKey) {
  return async (
    transaction: AdminAuthTransaction,
    staffId: string,
    at: Date,
    requestId: string,
    context: { clientAddress: string; userAgent: string },
  ): Promise<void> => {
    const staff = await transaction.platformStaff.findMany({
      select: { email: true, roles: true, status: true },
    });
    const owners = staff.filter(
      (member) => member.status === 'active' && member.roles.includes('platform_owner'),
    );
    await Promise.all(
      owners.map((owner) =>
        enqueuePlatformEmail(
          transaction,
          fieldKey,
          adminSignInAlertEmail(owner.email, staffId, at, requestId, context),
        ),
      ),
    );
  };
}
