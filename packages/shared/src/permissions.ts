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
/** Roles that read and answer WhatsApp conversations. Record scope in the service. */
const INBOX_STAFF = [...LEAD_STAFF, 'documentation_officer'] as const;
/** Roles that decide on documents and files: the documentation officer and the managers. */
const FILE_REVIEWERS = ['owner', 'branch_manager', 'documentation_officer'] as const;
/** Roles that agree terms with a student. */
const COUNSELLING_STAFF = ['owner', 'branch_manager', 'counsellor'] as const;
/** Roles that issue invoices, record receipts and request refunds. */
const FEE_STAFF = ['owner', 'branch_manager', 'finance'] as const;
/** Roles that may change or void money records: the owner and finance. */
const FEE_KEEPERS = ['owner', 'finance'] as const;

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
  // Search text is personal data: each search is audited. Record scope as for lead.read.
  'lead.search': LEAD_STAFF,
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
  // Tools: lookups from the country packs. No student data.
  'tool.read': ROLES,
  // Documents (Release 1, area 2). Record scope (own students, own branch) is applied in the service.
  'document.read': STUDENT_STAFF,
  'document.upload': STUDENT_STAFF,
  // A link to a document image. Audited per link. Finance never sees identity documents.
  'document.download': STUDENT_STAFF,
  'document.review': FILE_REVIEWERS,
  'checklist.generate': STUDENT_STAFF,
  // Add an item, mark one not applicable, reopen it: a judgement on what the file needs.
  'checklist.manage': FILE_REVIEWERS,
  // The facts behind a checklist include a prior visa refusal. Audited per read.
  'checklist.reveal_facts': STUDENT_STAFF,
  'review.read': FILE_REVIEWERS,
  'file.approve': FILE_REVIEWERS,
  // AI document reading and consistency findings (Release 1, area 3). Masked: no values.
  'document_ai.read': FILE_REVIEWERS,
  // Ask a model to read a document, or run the consistency checks. Costs money; audited.
  'document_ai.run': FILE_REVIEWERS,
  // Values read from a document, in clear. Sensitive; audited per read.
  'document_ai.reveal': FILE_REVIEWERS,
  // Resolve a finding, accept it as a genuine variation, or record a corrected document request.
  'finding.decide': FILE_REVIEWERS,
  // Message templates are read by everyone who writes to students.
  'template.read': ROLES,
  // Templates are the consultancy's legal text; the owner and their lawyer decide it.
  'template.manage': ['owner'],
  'agreement.read': STUDENT_STAFF,
  'agreement.manage': COUNSELLING_STAFF,
  // Providers and applications (Release 1, area 4). Record scope is applied in the service.
  'provider.read': STUDENT_STAFF,
  // Create, change, archive, and record a registration check: what opens the provider gate.
  'provider.manage': MANAGERS,
  'application.read': STUDENT_STAFF,
  'application.create': COUNSELLING_STAFF,
  'application.update': STUDENT_STAFF,
  // Which transitions a role may make is decided by APPLICATION_STAGE_MACHINE.
  'application.stage_change': STUDENT_STAFF,
  // The pack a person copies into the provider's portal. Sensitive fields stay masked.
  'application.pack_read': STUDENT_STAFF,
  // NOC on an application (Release 1, area 5): applied, issued, number and dates.
  'noc.manage': STUDENT_STAFF,
  // Visa cases (Release 1, area 5). Record scope is applied in the service.
  'visa.read': STUDENT_STAFF,
  // Open a case from an application, and record CoE, OSHC, health examination and biometrics.
  'visa.update': STUDENT_STAFF,
  // Which transitions a role may make is decided by VISA_STAGE_MACHINE.
  'visa.stage_change': STUDENT_STAFF,
  // The documentation officer's gate: the file is ready to lodge. Checked again by the machine.
  'visa.sign_off': FILE_REVIEWERS,
  // The health examination and the refusal, in clear. Sensitive; audited per read.
  'visa.reveal_sensitive': STUDENT_STAFF,
  // Funds worksheet amounts are sensitive: every read is audited.
  'funds_worksheet.read': STUDENT_STAFF,
  'funds_worksheet.write': STUDENT_STAFF,
  // Fees (Release 1, area 6). Scope in the service: finance and branch managers see students of
  // their branches, counsellors the students they counsel. Finance sees the student's name and
  // fee records only, never the student record, documents or visa data.
  'fee.read': [...FEE_STAFF, 'counsellor'],
  'fee_schedule.manage': FEE_KEEPERS,
  'invoice.issue': FEE_STAFF,
  // A line amount different from the schedule's. Needs a reason, stored on the line and audited.
  'fee.override': MANAGERS,
  'invoice.void': FEE_KEEPERS,
  'receipt.record': FEE_STAFF,
  'receipt.void': FEE_KEEPERS,
  'refund.request': FEE_STAFF,
  // Which transitions a role may make is decided by REFUND_STATUS_MACHINE.
  'refund.decide': ['owner'],
  'refund.record_payment': FEE_KEEPERS,
  // Money sent to the institution, on an application (workflow step 7).
  'remittance.read': [...STUDENT_STAFF, 'finance'],
  'remittance.record': [...STUDENT_STAFF, 'finance'],
  // Compliance hub (Release 1, area 7). Branch managers see the licences, deposits, staff and
  // board rows of their branches only; that scope is applied in the service.
  'compliance.read': MANAGERS,
  // Record or correct a branch licence or security deposit, and upload their documents.
  'licence.manage': ['owner'],
  'staff_register.read': MANAGERS,
  'staff_register.manage': MANAGERS,
  // Anyone on staff records a complaint: front desk takes most of them.
  'grievance.create': ROLES,
  // Every grievance in the person's branches.
  'grievance.read': MANAGERS,
  // Assign, change status, resolve.
  'grievance.manage': MANAGERS,
  // Read and add steps to the grievances assigned to oneself. The service limits it to those.
  'grievance.work_assigned': ROLES,
  // Quarterly and annual reports, their CSV exports and the fee ledger export.
  'compliance_report.manage': ['owner'],
  // The audit log as CSV. Audited itself.
  'audit.export': ['owner'],
  // Aggregates only: counts by stage and branch. No student appears by name.
  'dashboard.read': MANAGERS,
  // Student portal (Release 1, area 8). Invite a student, send the invite again, or disable
  // the account. Record scope (own students, own branches) is applied in the service.
  'portal.invite': COUNSELLING_STAFF,
  // Record a consent the student or guardian gave on paper. Record scope in the service.
  'consent.record': COUNSELLING_STAFF,
  // Read and reply to a student's portal messages on the student record. Record scope in the
  // service: counsellors their own students, documentation officers their assigned files.
  'portal.message': STUDENT_STAFF,
  // Correction and deletion requests from the portal: list them and record the decision.
  // Deciding deletes nothing; the retention service does that once it exists.
  'data_request.manage': ['owner'],
  // WhatsApp (Release 1, area 9). Connect and disconnect the office's number: it carries every
  // enquiry, so only the owner.
  'whatsapp.manage': ['owner'],
  // See whether a number is connected, which, and the last connect attempt (never a token): the
  // roles that take enquiries and will work the inbox.
  'whatsapp.read': LEAD_STAFF,
  // The WhatsApp inbox (`/inbox`, area 9). Record scope is applied in the service: the owner
  // sees every conversation; branch managers and front desk those on their offices' numbers
  // and those assigned to them; counsellors those assigned to them, unassigned ones on their
  // offices' numbers, and ones linked to their students or leads; documentation officers those
  // linked to students in their offices. Mark read is part of reading.
  // Documentation officers see the conversations linked to students in their offices (9 December
  // 2026 review), so they can answer document questions where the student asks them.
  'inbox.read': INBOX_STAFF,
  // Send a reply, a template or the portal upload link. A named person presses send; audited.
  // Also clears the "a document arrived" banner: whoever may send the link may say it is handled.
  'inbox.reply': INBOX_STAFF,
  // Add an internal note to a conversation.
  'inbox.note': INBOX_STAFF,
  // Linking to a lead or student, recording opt-in, closing and reopening. Not documentation
  // officers: they work on files, not enquiries.
  'inbox.update': LEAD_STAFF,
  // Managers assign to anyone who works the inbox; a counsellor may only take an unassigned
  // conversation for themselves. The service applies that rule.
  'inbox.assign': COUNSELLING_STAFF,
  // Ask AI for a suggested reply or a summary. Costs money; audited. Never sent by itself.
  'inbox.suggest': LEAD_STAFF,
  // Support sessions (Release 1, area 11): see Admissions OS support's requests for access, and
  // approve, deny or end them. Only the owner: it opens every record, read only, for a while.
  'support_access.read': ['owner'],
  'support_access.decide': ['owner'],
  // Our billing of the organisation (Release 1, area 11): its plan, usage against the plan,
  // plan changes, our invoices, payments and credit notes. Money people only.
  'billing.read': ['owner', 'finance'],
  // Ask for a Dodo checkout link for the organisation's plan. It commits the organisation to pay.
  'billing.checkout': ['owner'],
  // Security settings (Release 1, area 11): two-factor (always on), the staff idle timeout and
  // the allowed email domains for invites. They decide who can join and how long sessions last.
  'security_settings.read': ['owner'],
  'security_settings.update': ['owner'],
  // The organisation's own export and deletion requests (`/settings/security`, `/settings/data`).
  'organisation_data_request.read': ['owner'],
  // Ask for the full export and download it: every record and document. Audited and alerted.
  'organisation.export': ['owner'],
  // Ask for the organisation's deletion, or withdraw that request. Deletes nothing by itself.
  'organisation.deletion_request': ['owner'],
  // The retention schedule, read only. Compliance work, so the managers.
  'retention.read': MANAGERS,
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
