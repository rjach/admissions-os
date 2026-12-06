/**
 * The permission matrix. One table, used by the API to decide and by the web
 * app to hide what a person cannot do. The API decision is the only one that
 * counts; hiding a button is not access control.
 *
 * Adding an action: add a row here and a case in permissions.test.ts in the
 * same change. See .claude/rules/security.md.
 */
export const ROLES = [
  'owner',
  'branch_manager',
  'counsellor',
  'documentation_officer',
  'finance',
  'front_desk',
] as const;

export type Role = (typeof ROLES)[number];

export const PERMISSIONS = {
  'organisation.read': ROLES,
  'organisation.update': ['owner'],
  'branch.read': ROLES,
  'branch.manage': ['owner'],
  'member.read': ['owner', 'branch_manager'],
  'member.manage': ['owner'],
  'audit.read': ['owner'],
  // Every signed-in person can see and switch their own session.
  'session.read': ROLES,
  'session.switch': ROLES,
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof PERMISSIONS;

/**
 * Whether a role may perform an action. Deny by default: an unknown action
 * or role is refused.
 *
 * @param role - The actor's role in the organisation
 * @param action - The action being attempted
 * @returns true only when the matrix lists the role for the action
 */
export function can(role: Role, action: Action): boolean {
  // The types say `action` is always in the matrix, but values reach here from
  // sessions and casts, so the lookup is treated as possibly missing.
  const matrix: Record<string, readonly Role[] | undefined> = PERMISSIONS;
  const allowedRoles = matrix[action];
  return allowedRoles?.includes(role) ?? false;
}
