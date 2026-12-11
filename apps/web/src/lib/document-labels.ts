import type {
  AGREEMENT_SEND_CHANNELS,
  AgreementStatus,
  ChecklistItemStatus,
  FileReviewState,
  GenerateChecklistBody,
  SIGNATURE_METHODS,
  StudentStageGate,
  TemplateKind,
  TemplatePlaceholder,
  UploadRejectionReason,
} from '@aos/shared';

/**
 * How document, review, agreement and template codes are named on screen.
 * Whole phrases, so each can be translated as one. Nothing here judges
 * whether a document or a person is genuine (claims-and-wording.md).
 */

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const ITEM_STATUS_LABELS: Record<ChecklistItemStatus, string> = {
  missing: 'Missing',
  uploaded: 'Waiting for review',
  in_review: 'In review',
  approved: 'Approved',
  returned: 'Returned',
  not_applicable: 'Not applicable',
};

export const ITEM_STATUS_TONES: Record<ChecklistItemStatus, BadgeTone> = {
  missing: 'neutral',
  uploaded: 'primary',
  in_review: 'primary',
  approved: 'success',
  returned: 'warning',
  not_applicable: 'neutral',
};

export const FILE_REVIEW_STATE_LABELS: Record<FileReviewState, string> = {
  none: 'Nothing to review',
  documents_awaiting_review: 'Documents waiting for review',
  ready_for_approval: 'Ready for file approval',
  approved: 'File approved',
};

export const FILE_REVIEW_STATE_TONES: Record<FileReviewState, BadgeTone> = {
  none: 'neutral',
  documents_awaiting_review: 'primary',
  ready_for_approval: 'warning',
  approved: 'success',
};

/** Why the upload check refused a file. About the file's form, never its authenticity. */
export const REJECTION_REASON_LABELS: Record<UploadRejectionReason, string> = {
  type: 'The file is not a PDF, JPEG, PNG or HEIC file. Scan or save it in one of those formats.',
  size: 'The file is larger than uploads allow. Scan it at a lower resolution or split it.',
  pages: 'The file has more pages than uploads allow. Split it into separate files.',
  malware: 'The virus scan refused this file. Ask for a fresh scan of the original.',
};

/** Why a file cannot be approved yet, from the API's refusal. */
export const FILE_APPROVAL_BLOCKER_LABELS: Record<string, string> = {
  no_checklist: 'Build the checklist first.',
  undetermined_rules:
    'Some requirements depend on facts not recorded yet. Record them and rebuild the checklist.',
  no_items: 'The checklist has no documents in it yet.',
  items_not_settled: 'Every document must be approved or marked not applicable first.',
  open_findings: 'Some findings are still open. Look at each one first.',
  already_approved: 'The file is already approved.',
};

/** A stage move refused because a step a named person completes is not done. */
export const GATE_LABELS: Record<StudentStageGate, string> = {
  current_consent:
    'The student or their guardian must give consent first, in the portal or on a paper form you record.',
  signed_agreement: 'The service agreement must be signed first.',
  file_approval: 'The documents file must be approved first.',
  coe_issued: 'An application must have its CoE issued first.',
};

type Facts = GenerateChecklistBody['facts'];
export type FactName = Extract<keyof Facts, string>;

/** The student facts the country pack rules test, in the order the form asks them. */
export const FACT_LABELS: Record<FactName, string> = {
  'funding.route': 'How studies are funded',
  'sponsors.count': 'Number of sponsors',
  'sponsors.income_sources': 'Sponsors’ sources of income',
  marital_status: 'Marital status',
  'dependants.count': 'Number of dependants',
  'age.years': 'Age in years',
  'study_gap.months': 'Gap in study, in months',
  'employment.has_history': 'Has work experience',
  'visa_history.prior_refusal': 'Has had a visa refused before',
  'provider.type': 'Type of institution',
  'education.bachelor_completed': 'Has completed a bachelor’s degree',
  'education.foreign_qualification': 'Has a qualification from outside Nepal',
  'offer.received': 'Has received an offer',
};

export const FUNDING_ROUTE_LABELS: Record<NonNullable<Facts['funding.route']>, string> = {
  loan: 'Education loan',
  savings: 'Savings',
  mixed: 'Loan and savings',
};

export const INCOME_SOURCE_LABELS: Record<
  NonNullable<Facts['sponsors.income_sources']>[number],
  string
> = {
  salary: 'Salary',
  business: 'Business',
  rental: 'Rent',
  pension: 'Pension',
  agriculture: 'Agriculture',
};

export const MARITAL_STATUS_LABELS: Record<NonNullable<Facts['marital_status']>, string> = {
  single: 'Single',
  married: 'Married',
};

export const PROVIDER_TYPE_LABELS: Record<NonNullable<Facts['provider.type']>, string> = {
  university: 'University',
  tafe: 'TAFE',
  school: 'School',
  private_college: 'Private college',
};

export const CONFIDENCE_LABELS: Record<'H' | 'M' | 'L', string> = {
  H: 'High confidence: read from the official source',
  M: 'Medium confidence: several sources agree',
  L: 'Low confidence: check the official source',
};

export const AGREEMENT_STATUS_LABELS: Record<AgreementStatus, string> = {
  draft: 'Generated',
  sent: 'Given to the student',
  signed: 'Signed',
  void: 'Replaced',
};

export const AGREEMENT_STATUS_TONES: Record<AgreementStatus, BadgeTone> = {
  draft: 'primary',
  sent: 'warning',
  signed: 'success',
  void: 'neutral',
};

export const SEND_CHANNEL_LABELS: Record<(typeof AGREEMENT_SEND_CHANNELS)[number], string> = {
  in_person: 'In person',
  email: 'Email',
  whatsapp: 'WhatsApp',
  other: 'Other',
};

export const SIGNATURE_METHOD_LABELS: Record<(typeof SIGNATURE_METHODS)[number], string> = {
  signed_copy_upload: 'Signed copy uploaded',
  portal_acceptance: 'Accepted in the student portal',
};

export const TEMPLATE_KIND_LABELS: Record<TemplateKind, string> = {
  agreement: 'Agreement',
  receipt: 'Receipt',
  letter: 'Letter',
  message: 'Message',
};

/** What each template placeholder is filled with. */
export const PLACEHOLDER_LABELS: Record<TemplatePlaceholder, string> = {
  'organisation.trading_name': 'Your trading name',
  'organisation.legal_name': 'Your legal name',
  'organisation.licence_number': 'Your licence number',
  'branch.name': 'The student’s branch',
  'branch.address': 'The branch address',
  'student.full_name': 'The student’s full name',
  'student.phone': 'The student’s phone',
  'student.email': 'The student’s email',
  'student.intake': 'The intake the student aims for',
  'student.destination': 'The student’s destination',
  'today.ad': 'Today’s date',
  'agreement.services': 'Services, written for each student',
  'agreement.fees': 'Fees, written for each student',
  'agreement.institutions': 'Institutions, written for each student',
};
