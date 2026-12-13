import { ORGANISATION_EXPORT_EXCLUSIONS, type OrganisationExportExclusionKind } from '@aos/shared';

/**
 * What the organisation's full export contains, model by model, and what it
 * leaves out and why. Every tenant model is either exported or listed in
 * EXPORT_EXCLUDED_MODELS; export-manifest.test.ts reads the schema and fails
 * when a model or a secret, sealed or hashed field is not accounted for here.
 *
 * Each exclusion names a kind from ORGANISATION_EXPORT_EXCLUSIONS in
 * `@aos/shared`, which holds the plain words and the reason. The zip's
 * `manifest.json` and the staff app's `/settings/data` both read that list.
 */

type Kind = OrganisationExportExclusionKind;

/** Tenant models left out of the export entirely. */
export const EXPORT_EXCLUDED_MODELS: Readonly<Record<string, Kind>> = {
  Subscription: 'our_billing',
  PlanChange: 'our_billing',
  PlatformInvoice: 'our_billing',
  PlatformPayment: 'our_billing',
  PlatformCreditNote: 'our_billing',
  Job: 'work_queue',
  JobSchedule: 'work_queue',
  EmailOutbox: 'work_queue',
};

/** Fields left out of an exported model. */
export const EXPORT_EXCLUDED_FIELDS: Readonly<Record<string, Readonly<Record<string, Kind>>>> = {
  Membership: { inviteTokenHash: 'hashed_secret' },
  PortalAccount: { inviteTokenHash: 'hashed_secret', codeHash: 'hashed_secret' },
  PortalSession: { secretHash: 'hashed_secret' },
  WhatsAppConnectAttempt: {
    stateHash: 'hashed_secret',
    sessionBinding: 'hashed_secret',
    codeSealed: 'sealed_credential',
  },
  ChannelAccount: { tokenSealed: 'sealed_credential' },
  WhatsAppWebhookEvent: { batchSealed: 'sealed_transient', deliveryHash: 'sealed_transient' },
  Student: { dateOfBirthSealed: 'sealed_sensitive', passportNumberSealed: 'sealed_sensitive' },
  DocumentChecklist: { factsSealed: 'sealed_sensitive' },
  DocumentExtraction: { valuesSealed: 'sealed_sensitive' },
  DocumentFinding: { valuesSealed: 'sealed_sensitive' },
  VisaCase: { healthExaminationSealed: 'sealed_sensitive', refusalSealed: 'sealed_sensitive' },
  FundsWorksheet: { amountsSealed: 'sealed_sensitive' },
  StudentProfile: { visaHistorySealed: 'sealed_sensitive' },
  SupportAccessRequest: { requestedByStaffId: 'our_staff' },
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

/** The reason written into `manifest.json` for an exclusion: what, then why. */
export function exclusionReason(kind: Kind): string {
  const exclusion = ORGANISATION_EXPORT_EXCLUSIONS[kind];
  return `${exclusion.what} ${exclusion.why}`;
}

/** Excluded record types with their reasons, as `manifest.json` lists them. */
export function excludedRecordTypeReasons(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(EXPORT_EXCLUDED_MODELS).map(([model, kind]) => [model, exclusionReason(kind)]),
  );
}

/** Excluded fields with their reasons, by model, as `manifest.json` lists them. */
export function excludedFieldReasons(): Record<string, Record<string, string>> {
  return Object.fromEntries(
    Object.entries(EXPORT_EXCLUDED_FIELDS).map(([model, fields]) => [
      model,
      Object.fromEntries(
        Object.entries(fields).map(([field, kind]) => [field, exclusionReason(kind)]),
      ),
    ]),
  );
}

/** The zip path of a model's records. */
export function recordFileName(model: string): string {
  return `records/${model}.json`;
}
