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

/**
 * Who each role is for, shown when choosing one. From docs/01-personas-and-jobs.md.
 * Says only what is true today: of these roles, only a branch manager sees the team.
 */
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: 'Runs the consultancy. Manages the team.',
  branch_manager: 'Runs one office. Can see the team.',
  counsellor: 'Works with students from first contact to offer.',
  documentation_officer: 'Prepares each file from offer to visa lodgement.',
  finance: 'Receipts, invoices and commission.',
  front_desk: 'Walk-ins and first enquiries.',
};
