import type { Lead, LeadListItem, Student, StudentListItem, Task } from '@aos/shared';
import { ok } from './fake-api';

/*
  Synthetic records for screen tests. Invented names, numbers that cannot be
  real (personal-data.md, "Test data"), and IDs in the API's 24-hex form.
*/

export const BRANCH_ID = '00000000000000000000b001';
export const OTHER_BRANCH_ID = '00000000000000000000b002';
export const COUNSELLOR_ID = '00000000000000000000c001';
export const OFFICER_ID = '00000000000000000000c002';
export const LEAD_ID = '00000000000000000000a001';
export const STUDENT_ID = '00000000000000000000d001';
export const TASK_ID = '00000000000000000000e001';

export const BRANCHES = {
  items: [
    { id: BRANCH_ID, name: 'Synthetic Town Office', address: null, status: 'open' },
    { id: OTHER_BRANCH_ID, name: 'Synthetic Valley Office', address: null, status: 'open' },
  ],
  nextCursor: null,
};

export const DIRECTORY = {
  items: [
    { id: COUNSELLOR_ID, name: 'Synthetic Counsellor', role: 'counsellor', branchIds: [BRANCH_ID] },
    {
      id: OFFICER_ID,
      name: 'Synthetic Officer',
      role: 'documentation_officer',
      branchIds: [BRANCH_ID],
    },
  ],
  nextCursor: null,
};

/** The lookups most screens make for names: branches and colleagues. */
export const LOOKUPS = {
  'GET /branches?limit=100': ok(BRANCHES),
  'GET /members/directory?limit=100': ok(DIRECTORY),
};

export const LEAD_ROW: LeadListItem = {
  id: LEAD_ID,
  fullName: 'Synthetic Enquirer',
  phone: '+977 000 000 0000',
  stage: 'new',
  source: 'walk_in',
  branchId: BRANCH_ID,
  owner: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  lastContactAt: null,
  nextAction: 'Call back about intakes',
  nextActionDueAt: '2026-12-01T10:00:00.000Z',
  createdAt: '2026-11-30T10:00:00.000Z',
};

export const LEAD: Lead = {
  ...LEAD_ROW,
  email: 'enquirer@synthetic.invalid',
  campaign: null,
  destinationCountry: 'AU',
  preferredIntake: '2027-02',
  levelSought: 'bachelor',
  firstContactAt: null,
  studentId: null,
  updatedAt: '2026-11-30T10:00:00.000Z',
  nextStages: ['contacted', 'qualified', 'lost'],
};

export const STUDENT_ROW: StudentListItem = {
  id: STUDENT_ID,
  fullName: 'Synthetic Student',
  stage: 'documents',
  branchId: BRANCH_ID,
  counsellor: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  intake: '2027-07',
  destinationCountry: 'AU',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

export const STUDENT: Student = {
  ...STUDENT_ROW,
  phone: '+977 000 000 0001',
  email: 'student@synthetic.invalid',
  preferredLanguage: 'en',
  levelSought: 'master',
  documentationOfficer: null,
  leadId: LEAD_ID,
  createdAt: '2026-11-30T10:00:00.000Z',
  sensitive: { dateOfBirth: { isSet: true }, passportNumber: { isSet: false } },
  nextStages: ['onboarding', 'applications', 'withdrawn'],
};

export const TASK: Task = {
  id: TASK_ID,
  title: 'Synthetic task: ask for the transcript',
  dueAt: '2026-12-01T18:00:00.000Z',
  state: 'open',
  assignee: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  createdBy: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
  subject: { type: 'student', id: STUDENT_ID },
  completedAt: null,
  createdAt: '2026-11-30T10:00:00.000Z',
};

export const page = (items: unknown[], nextCursor: string | null = null) =>
  ok({ items, nextCursor });

/** The illustration an empty, missing or failed state must show. */
export function illustrationIn(element: Element | null): SVGElement | null {
  return element?.querySelector('svg') ?? null;
}

/** The first of several matches, such as a button shown in the header and in an empty state. */
export function first<Item>(items: Item[]): Item {
  const [item] = items;
  if (item === undefined) throw new Error('Expected at least one match, found none.');
  return item;
}
