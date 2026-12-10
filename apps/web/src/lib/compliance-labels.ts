import type {
  ComplianceDateStatus,
  ComplianceDocumentPurpose,
  ComplianceFlagCode,
  DepositForm,
  GrievanceStatus,
  GRIEVANCE_CHANNELS,
} from '@aos/shared';

/*
  How compliance codes are named on screen. Whole phrases, so each can be
  translated as one. Calm and factual: the board says what the records show,
  never that the consultancy is "compliant" or "approved".
*/

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const DATE_STATUS_LABELS: Record<ComplianceDateStatus, string> = {
  missing: 'Not recorded',
  valid: 'In date',
  expiring: 'Expiring soon',
  expired: 'Expired',
};

export const DATE_STATUS_TONES: Record<ComplianceDateStatus, BadgeTone> = {
  missing: 'warning',
  valid: 'success',
  expiring: 'warning',
  expired: 'danger',
};

export const DEPOSIT_FORM_LABELS: Record<DepositForm, string> = {
  cash_deposit: 'Cash deposit',
  bank_guarantee: 'Security issued by a bank',
};

export const GRIEVANCE_STATUS_LABELS: Record<GrievanceStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const GRIEVANCE_STATUS_TONES: Record<GrievanceStatus, BadgeTone> = {
  open: 'warning',
  in_progress: 'primary',
  resolved: 'success',
  closed: 'neutral',
};

export const GRIEVANCE_CHANNEL_LABELS: Record<(typeof GRIEVANCE_CHANNELS)[number], string> = {
  in_person: 'In person',
  phone: 'Phone call',
  email: 'Email',
  whatsapp: 'WhatsApp',
  letter: 'Letter',
  other: 'Other',
  portal: 'Student portal',
};

export const DOCUMENT_PURPOSE_LABELS: Record<ComplianceDocumentPurpose, string> = {
  licence: 'Licence file',
  deposit: 'Deposit file',
  premises: 'Premises file',
  staff_qualification: 'Certificate',
};

export const REPORT_KIND_LABELS: Record<'quarterly' | 'annual', string> = {
  quarterly: 'Quarterly',
  annual: 'Annual',
};

/** One flag on the board: its title, a plain explanation and where to act. */
export interface FlagText {
  title: string;
  explanation: string;
  /** Said when the count is zero. */
  clear: string;
}

export const FLAG_TEXT: Record<ComplianceFlagCode, FlagText> = {
  licence_missing: {
    title: 'Offices with no licence recorded',
    explanation: 'Record each office’s licence as it is written, with its issue and expiry dates.',
    clear: 'Every office has a licence recorded.',
  },
  licence_expiring: {
    title: 'Licences expiring within 90 days',
    explanation: 'Renewal reminders go to the owner 90, 60 and 30 days before expiry.',
    clear: 'No licence expires within 90 days.',
  },
  licence_expired: {
    title: 'Licences past their expiry date',
    explanation: 'Record the renewed licence when it arrives.',
    clear: 'No recorded licence is past its expiry date.',
  },
  deposit_missing: {
    title: 'Offices with no security deposit recorded',
    explanation: 'Record the cash deposit or the bank’s security letter as the bank wrote it.',
    clear: 'Every office has a deposit recorded.',
  },
  deposit_expiring: {
    title: 'Deposits expiring within 90 days',
    explanation:
      'Security issued by a bank usually has an expiry date. Record the new one when it is renewed.',
    clear: 'No deposit expires within 90 days.',
  },
  deposit_expired: {
    title: 'Deposits past their expiry date',
    explanation: 'Record the renewed security when the bank issues it.',
    clear: 'No recorded deposit is past its expiry date.',
  },
  students_without_signed_agreement: {
    title: 'Active students without a signed agreement',
    explanation: 'Each student needs a signed service agreement on record before work goes on.',
    clear: 'Every active student has a signed agreement on record.',
  },
  invoices_outstanding_over_30_days: {
    title: 'Invoices outstanding for more than 30 days',
    explanation: 'Money still owed on invoices issued more than 30 days ago.',
    clear: 'No invoice has been outstanding for more than 30 days.',
  },
  counsellors_without_qualification: {
    title: 'Counsellors with students and no qualification record',
    explanation: 'Add their degree or counselling training to the staff register.',
    clear: 'Everyone counselling students has a qualification record.',
  },
  open_grievances: {
    title: 'Open complaints',
    explanation: 'Complaints not yet resolved or closed.',
    clear: 'No complaint is open.',
  },
};

/** Record types in the audit log, by the names people use. */
export const AUDIT_RECORD_TYPE_LABELS: Record<string, string> = {
  student: 'Student',
  lead: 'Enquiry',
  document: 'Document',
  checklist_item: 'Checklist item',
  agreement: 'Agreement',
  application: 'Application',
  visa_case: 'Visa case',
  provider: 'Provider',
  invoice: 'Invoice',
  receipt: 'Receipt',
  refund: 'Refund',
  remittance: 'Remittance',
  fee_schedule_item: 'Fee schedule item',
  member: 'Colleague',
  branch: 'Office',
  organisation: 'Organisation',
  template: 'Template',
  task: 'Task',
  note: 'Note',
  grievance: 'Complaint',
  branch_licence: 'Licence',
  branch_deposit: 'Deposit',
  staff_qualification: 'Qualification',
  compliance_report: 'Compliance report',
  portal_account: 'Portal account',
  portal_message: 'Portal message',
  data_request: 'Data request',
  // Release 1 area 11.
  route: 'Page',
  support_access_request: 'Support access request',
  organisation_data_request: 'Export or deletion request',
  platform_invoice: 'Invoice from Admissions OS',
  platform_payment: 'Payment to Admissions OS',
  platform_credit_note: 'Credit note from Admissions OS',
  billing_event: 'Card payment update',
  message: 'WhatsApp message',
};

/** Actions people look for most in the audit log. Others can be typed as a code. */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'auth.sign_in': 'Signed in',
  'auth.sign_in_failed': 'Sign-in failed',
  'auth.sign_out': 'Signed out',
  'auth.two_factor_enrol': 'Set up two-factor',
  'member.invite': 'Invited a colleague',
  'member.role_change': 'Changed a role',
  'member.deactivate': 'Deactivated a colleague',
  'student.create': 'Added a student',
  'student.update': 'Changed a student',
  'student.assign': 'Assigned a student',
  'student.reveal_sensitive': 'Viewed a sensitive field',
  'student.search': 'Searched students',
  'document.upload_start': 'Started a document upload',
  'document.upload_complete': 'Uploaded a document',
  'document.download': 'Opened a document',
  'document.review': 'Reviewed a document',
  'file.approve': 'Approved a file',
  'agreement.sign': 'Signed or recorded a signed agreement',
  'application.stage_change': 'Moved an application',
  'visa_case.stage_change': 'Moved a visa case',
  'invoice.issue': 'Issued an invoice',
  'invoice.void': 'Voided an invoice',
  'receipt.record': 'Recorded a payment',
  'refund.decide': 'Decided a refund',
  'remittance.record': 'Recorded a remittance',
  'licence.record': 'Recorded a licence',
  'licence.update': 'Corrected a licence',
  'deposit.record': 'Recorded a deposit',
  'deposit.update': 'Corrected a deposit',
  'staff_qualification.add': 'Added a qualification',
  'staff_qualification.update': 'Changed a qualification',
  'staff_qualification.remove': 'Removed a qualification',
  'compliance_document.upload_complete': 'Uploaded a compliance file',
  'compliance_document.download': 'Opened a compliance file',
  'grievance.create': 'Recorded a complaint',
  'grievance.add_note': 'Added a step to a complaint',
  'grievance.assign': 'Assigned a complaint',
  'grievance.change_status': 'Changed a complaint’s status',
  'grievance.resolve': 'Resolved a complaint',
  'compliance_report.create': 'Saved a report',
  'compliance_report.mark_submitted': 'Marked a report submitted',
  'compliance_report.export': 'Exported a report',
  'fee_ledger.export': 'Exported the fee ledger',
  'audit.export': 'Exported the audit log',
  // Student portal (area 8). Actions by a student show "Student portal" as the actor.
  'portal.invite': 'Invited a student to the portal',
  'portal.disable': 'Disabled a student’s portal access',
  'portal.invite_accept': 'Accepted a portal invite',
  'portal.invite_failed': 'Opened a portal invite that did not work',
  'portal.sign_in': 'Signed in to the portal',
  'portal.sign_out': 'Signed out of the portal',
  'portal.code_failed': 'Entered a wrong portal sign-in code',
  'portal.code_exhausted': 'Used up the tries for a portal sign-in code',
  'consent.record': 'Recorded a paper consent',
  'consent.give': 'Gave consent in the portal',
  'consent.withdraw': 'Withdrew consent in the portal',
  'consent.ai_change': 'Changed the AI reading choice in the portal',
  'student_profile.update': 'Saved the portal profile',
  'student_profile.read_own': 'Opened their own portal profile',
  'student_profile.reveal_visa_history': 'Viewed a student’s visa history',
  'student.language_change': 'Changed the portal language',
  'portal_message.send': 'Sent a message from the portal',
  'portal_message.reply': 'Replied to a student in the portal',
  'data_request.create': 'Asked for a data correction or deletion',
  'data_request.decide': 'Decided a data request',
  'privacy.export': 'Downloaded their own data',
  // Admissions OS support (area 11). The actor shows as "Admissions OS support".
  'support.request': 'Admissions OS support asked for access',
  'support.approve': 'Approved support access',
  'support.deny': 'Denied support access',
  'support.end': 'Ended support access',
  'support.issue_code': 'Admissions OS support was given a sign-in code',
  'support.session_open': 'Admissions OS support signed in',
  'support.session_sign_out': 'Admissions OS support signed out',
  'support.read': 'Admissions OS support opened this',
  'support.refused': 'Admissions OS support was refused this',
  // The account, as Admissions OS changed it. Copies of our own audit events.
  'tenant.create': 'Admissions OS created the account',
  'tenant.suspend': 'Admissions OS suspended the account',
  'tenant.restore': 'Admissions OS restored the account',
  'plan.change': 'Admissions OS changed the plan',
  'plan.custom_price': 'Admissions OS set a custom price',
  'plan.extend_pilot': 'Admissions OS extended the pilot',
  'platform_invoice.issue': 'Admissions OS issued an invoice',
  'platform_payment.record': 'Admissions OS recorded a payment',
  'platform_credit_note.issue': 'Admissions OS issued a credit note',
  'billing.checkout_request': 'Asked for a card payment page',
  'billing.checkout_ready': 'Card payment page ready',
  'billing.dodo_event_applied': 'Card payment update applied',
  'billing.dodo_event_ignored': 'Card payment update received, nothing changed',
  // Settings and data (area 11).
  'security_settings.update': 'Changed security settings',
  'organisation.export_request': 'Asked for a full export',
  'organisation.export_sealed_values': 'Asked for sealed values in the full export',
  'organisation.export_ready': 'Full export ready',
  'organisation.export_failed': 'Full export could not be prepared',
  'organisation.export_download': 'Downloaded the full export',
  'organisation.export_deleted': 'Full export file deleted',
  'organisation.deletion_request': 'Asked to delete the organisation',
  'organisation.deletion_withdraw': 'Withdrew the deletion request',
  // WhatsApp sends held after a suspension.
  'whatsapp_message.held': 'Held a WhatsApp message queued before the suspension',
  'whatsapp_message.send_held': 'Sent a held WhatsApp message',
  'whatsapp_message.cancel_held': 'Cancelled a held WhatsApp message',
};

/** @returns the action's plain name, or its code when it has none yet */
export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

/** The value the API writes for a path part that was not in the ID format. */
const NOT_AN_ID = 'not_an_id';

/**
 * A support event's record, `GET /students/:studentId studentId=<id>`, split
 * into the route pattern and the record IDs in the path, in order.
 *
 * @returns The pattern and the IDs, or null when the value is not in that shape
 */
export function supportRouteOf(resourceId: string): { route: string; recordIds: string[] } | null {
  const [method, pattern, ...parameters] = resourceId.split(' ');
  if (!method || !pattern?.startsWith('/')) return null;
  const recordIds = parameters.map((part) => {
    const value = part.slice(part.indexOf('=') + 1);
    return value === NOT_AN_ID ? 'not an ID' : value;
  });
  return { route: `${method} ${pattern}`, recordIds };
}

/** @returns the record type's plain name, or its code when it has none yet */
export function auditRecordTypeLabel(resourceType: string): string {
  return AUDIT_RECORD_TYPE_LABELS[resourceType] ?? resourceType;
}
