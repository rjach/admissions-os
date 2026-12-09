/**
 * What the organisation's full export contains, model by model, and what it
 * leaves out and why. Every tenant model is either exported or listed in
 * EXPORT_EXCLUDED_MODELS; export-manifest.test.ts reads the schema and fails
 * when a model or a secret, sealed or hashed field is not accounted for here.
 * The same reasons are written into the zip's `manifest.json`.
 */

const OUR_BILLING =
  'Admissions OS’s own records of billing the organisation, with our staff’s internal notes and draft invoices. The plan, issued invoices, payments and credit notes are on the billing page.';
const WORK_QUEUE =
  'Our background work queue: record IDs, attempts and lease state. No information the organisation entered.';
const HASH =
  'A hash of a sign-in secret or one-time code. Useless outside Admissions OS and never shown to anyone.';
const SEALED_SENSITIVE =
  'Sensitive values sealed with Admissions OS’s field key. They are left out rather than written in clear into a file; staff can still read them in the product through the audited reveal.';
const SEALED_SECRET =
  'A credential for another service (WhatsApp), sealed with its own key. Never exported.';
const SEALED_TRANSIENT =
  'A sealed copy of incoming WhatsApp data, kept only until it is processed. The messages themselves are in Message.';
const OUR_STAFF = 'Which member of Admissions OS staff asked. Never shown to the organisation.';

/** Tenant models left out of the export entirely. */
export const EXPORT_EXCLUDED_MODELS: Readonly<Record<string, string>> = {
  Subscription: OUR_BILLING,
  PlanChange: OUR_BILLING,
  PlatformInvoice: OUR_BILLING,
  PlatformPayment: OUR_BILLING,
  PlatformCreditNote: OUR_BILLING,
  BillingEvent: OUR_BILLING,
  Job: WORK_QUEUE,
  JobSchedule: WORK_QUEUE,
};

/** Fields left out of an exported model. */
export const EXPORT_EXCLUDED_FIELDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Membership: { inviteTokenHash: HASH },
  PortalAccount: { inviteTokenHash: HASH, codeHash: HASH },
  PortalSession: { secretHash: HASH },
  WhatsAppConnectAttempt: { stateHash: HASH, sessionBinding: HASH, codeSealed: SEALED_SECRET },
  ChannelAccount: { tokenSealed: SEALED_SECRET },
  WhatsAppWebhookEvent: { batchSealed: SEALED_TRANSIENT },
  Student: { dateOfBirthSealed: SEALED_SENSITIVE, passportNumberSealed: SEALED_SENSITIVE },
  DocumentChecklist: { factsSealed: SEALED_SENSITIVE },
  DocumentExtraction: { valuesSealed: SEALED_SENSITIVE },
  DocumentFinding: { valuesSealed: SEALED_SENSITIVE },
  VisaCase: { healthExaminationSealed: SEALED_SENSITIVE, refusalSealed: SEALED_SENSITIVE },
  FundsWorksheet: { amountsSealed: SEALED_SENSITIVE },
  StudentProfile: { visaHistorySealed: SEALED_SENSITIVE },
  SupportAccessRequest: { requestedByStaffId: OUR_STAFF },
};

/**
 * Every exported model, one `records/<Model>.json` file each, in this order.
 * Rows are written with every field except those in EXPORT_EXCLUDED_FIELDS.
 */
export const EXPORT_MODELS: readonly string[] = [
  'OrganisationProfile',
  'Branch',
  'Membership',
  'AuditEvent',
  'SupportAccessRequest',
  'OrganisationDataRequest',
  'AiRun',
  'AiBudgetPeriod',
  'Lead',
  'Student',
  'StudentStageChange',
  'Note',
  'Task',
  'DocumentChecklist',
  'ChecklistItem',
  'Document',
  'DocumentExtraction',
  'DocumentFinding',
  'FileApproval',
  'Template',
  'TemplateVersion',
  'ServiceAgreement',
  'Provider',
  'ProviderRegistrationCheck',
  'Application',
  'ApplicationStageChange',
  'VisaCase',
  'VisaStageChange',
  'FundsWorksheet',
  'FeeScheduleItem',
  'Invoice',
  'Receipt',
  'Refund',
  'NumberSeries',
  'FeeAccount',
  'Remittance',
  'BranchLicence',
  'BranchDeposit',
  'StaffQualification',
  'Grievance',
  'GrievanceStep',
  'ComplianceReport',
  'LicenceReminder',
  'PortalAccount',
  'PortalSession',
  'ConsentRecord',
  'StudentProfile',
  'PortalMessage',
  'DataRequest',
  'ChannelAccount',
  'WhatsAppConnectAttempt',
  'WhatsAppWebhookEvent',
  'Conversation',
  'Message',
  'MessageTemplate',
  'ConversationNote',
  'InboxSuggestion',
];

/**
 * The fields to leave out of one model's rows, in Prisma's `omit` shape.
 *
 * @param model - A model in EXPORT_MODELS
 * @returns `{ field: true }` for each excluded field; empty when none
 */
export function omittedFieldsOf(model: string): Record<string, true> {
  const excluded = EXPORT_EXCLUDED_FIELDS[model] ?? {};
  return Object.fromEntries(Object.keys(excluded).map((field) => [field, true as const]));
}

/** The zip path of a model's records. */
export function recordFileName(model: string): string {
  return `records/${model}.json`;
}
