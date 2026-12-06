/**
 * What each admin audit action means, in words. The API writes these codes
 * (apps/api/src/modules/admin-*, platform/admin-auth). An unknown code is
 * shown as itself, and the filter also accepts a code typed by hand.
 */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'tenant.create': 'Created a tenant',
  'plan.change': 'Changed a plan',
  'plan.custom_price': 'Set a custom price',
  'plan.extend_pilot': 'Extended a pilot',
  'flag.set': 'Set a feature flag',
  'staff.invite': 'Invited an admin',
  'staff.roles_change': "Changed an admin's roles",
  'staff.deactivate': 'Deactivated an admin',
  'admin.sign_in': 'Signed in',
  'admin.sign_out': 'Signed out',
  'admin.sign_in_failed': 'Sign-in failed',
  'admin.sign_in_refused_locked': 'Sign-in refused: locked',
  'admin.locked': 'Account locked',
  'admin.invite_accept': 'Accepted an invite',
  'admin.two_factor_enrol': 'Set up two-factor',
  'admin.owner_bootstrap': 'First owner created',
};

export const auditActionLabel = (action: string): string => AUDIT_ACTION_LABELS[action] ?? action;

/** Actions that are failures or lockouts, shown with a warning tone. */
export const WARNING_ACTIONS = new Set([
  'admin.sign_in_failed',
  'admin.sign_in_refused_locked',
  'admin.locked',
  'staff.deactivate',
]);
