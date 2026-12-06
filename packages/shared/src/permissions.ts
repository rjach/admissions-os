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

/** Roles that work on student files. Record scope (own students, own branch) is applied in the service. */
const STUDENT_STAFF = ['owner', 'branch_manager', 'counsellor', 'documentation_officer'] as const;
/** Roles that take enquiries. Front desk records walk-ins and calls. */
const LEAD_STAFF = ['owner', 'branch_manager', 'counsellor', 'front_desk'] as const;
const MANAGERS = ['owner', 'branch_manager'] as const;

export const PERMISSIONS = {
  'organisation.read': ROLES,
  'organisation.update': ['owner'],
  'branch.read': ROLES,
  'branch.manage': ['owner'],
  'member.read': ['owner', 'branch_manager'],
  'member.manage': ['owner'],
  // Names and roles of active colleagues, so anyone can pick a person by name (never type an ID).
  'member.directory': ROLES,
  'audit.read': ['owner'],
  'lead.read': LEAD_STAFF,
  'lead.create': LEAD_STAFF,
  'lead.update': LEAD_STAFF,
  'lead.assign': MANAGERS,
  'lead.convert': ['owner', 'branch_manager', 'counsellor'],
  'student.read': STUDENT_STAFF,
  'student.create': ['owner', 'branch_manager', 'counsellor'],
  'student.update': STUDENT_STAFF,
  'student.assign': MANAGERS,
  // Which transitions a role may make is decided by the stage machine (student-stages.ts).
  'student.stage_change': STUDENT_STAFF,
  // Reading a sensitive field in clear. Audited per read. Finance never sees identity numbers.
  'student.reveal_sensitive': STUDENT_STAFF,
  'student.search': STUDENT_STAFF,
  'note.create': STUDENT_STAFF,
  'task.read': ROLES,
  'task.create': ROLES,
  'task.update': ROLES,
  'today.read': ROLES,
  // Aggregates only: counts by stage and branch. No student appears by name.
  'dashboard.read': MANAGERS,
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
