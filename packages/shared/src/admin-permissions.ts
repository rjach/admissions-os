/**
 * The admin portal's permission matrix (docs/12-platform-admin.md, "Admin
 * roles"). Separate from the customer matrix in permissions.ts: no customer
 * role appears here and no platform role appears there.
 *
 * Adding an action: add a row here and a case in admin-permissions.test.ts in
 * the same change.
 */
export const PLATFORM_ROLES = ['platform_owner', 'support', 'finance', 'pack_editor'] as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const ADMIN_PERMISSIONS = {
  // Every admin can see who they are signed in as.
  'admin_session.read': PLATFORM_ROLES,
  'tenant.read': ['platform_owner', 'support', 'finance'],
  'tenant.create': ['platform_owner'],
  // Suspend and restore, for non-payment or a terms breach. Finance handles non-payment.
  'tenant.suspend': ['platform_owner', 'finance'],
  'plan.read': ['platform_owner', 'support', 'finance'],
  'plan.change': ['platform_owner', 'finance'],
  // A custom price is the platform owner's alone until there is a second approver.
  'plan.custom_price': ['platform_owner'],
  'plan.extend_pilot': ['platform_owner', 'finance'],
  // Our billing of consultancies (Release 1, area 11): invoices, payments, credit notes, the
  // Dodo mirror. Billing data is allowed across tenants; no student data is in it.
  'billing.read': ['platform_owner', 'finance'],
  // Draft, issue and discard invoices; record bank transfers; mark paid; issue credit notes.
  'billing.manage': ['platform_owner', 'finance'],
  // Start a Nepali fiscal year's invoice and credit note numbers, by hand (no sourced BS calendar).
  'fiscal_year.start': ['platform_owner', 'finance'],
  'flag.read': ['platform_owner', 'support'],
  'flag.manage': ['platform_owner', 'support'],
  // Support sessions: ask an organisation for read-only access, see the answer, open the
  // session and end it early. The organisation's owner approves; nobody here can.
  'support_access.read': ['platform_owner', 'support'],
  'support_access.manage': ['platform_owner', 'support'],
  // Organisations' own export and deletion requests: status and due dates, never a student's
  // request or an export file. Read only in Release 1.
  'organisation_data_request.read': ['platform_owner', 'support'],
  'staff.read': ['platform_owner'],
  'staff.manage': ['platform_owner'],
  'admin_audit.read': ['platform_owner'],
} as const satisfies Record<string, readonly PlatformRole[]>;

export type AdminAction = keyof typeof ADMIN_PERMISSIONS;

/**
 * Whether a member of our staff may perform an admin action. A person can hold
 * several roles; any one that allows the action is enough. Deny by default.
 *
 * @param roles - The staff member's roles, from the server-side record
 * @param action - The action being attempted
 * @returns true only when the matrix lists one of the roles for the action
 */
export function canAdmin(roles: readonly PlatformRole[], action: AdminAction): boolean {
  const matrix: Record<string, readonly PlatformRole[] | undefined> = ADMIN_PERMISSIONS;
  const allowedRoles = matrix[action];
  if (!allowedRoles) return false;
  return roles.some((role) => allowedRoles.includes(role));
}
