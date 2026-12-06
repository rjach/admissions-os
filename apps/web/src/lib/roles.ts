import type { Role } from '@aos/shared';

/** How each role is named on screen. Whole phrases, so each can be translated as one. */
export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  branch_manager: 'Branch manager',
  counsellor: 'Counsellor',
  documentation_officer: 'Documentation officer',
  finance: 'Finance',
  front_desk: 'Front desk',
};
