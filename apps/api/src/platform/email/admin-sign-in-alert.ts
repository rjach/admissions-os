import type { Database } from '../db/database';
import { adminSignInAlertEmail, type EmailSender } from './resend-email';

/**
 * Tells every active platform owner that an admin completed two-factor sign-in.
 * Reads through the admin client: the sign-in client may not list staff.
 * A refused or unconfirmed send is reported by the sender itself.
 */
export function createAdminSignInAlert(db: Pick<Database, 'admin'>, emailSender: EmailSender) {
  return async (staffId: string, at: Date, requestId: string): Promise<void> => {
    // The admin client filters staff by ID only. Our own staff list is a handful of rows.
    const staff = await db.admin.platformStaff.findMany({
      select: { email: true, roles: true, status: true },
    });
    const owners = staff.filter(
      (member) => member.status === 'active' && member.roles.includes('platform_owner'),
    );
    await Promise.all(
      owners.map((owner) =>
        emailSender.send(adminSignInAlertEmail(owner.email, staffId, at, requestId)),
      ),
    );
  };
}
