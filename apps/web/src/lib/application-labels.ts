import {
  REGISTRATION_CHECK_MAX_AGE_DAYS,
  type ApplicationPackField,
  type ApplicationStage,
  type ProviderChannel,
  type ProviderGate,
  type ProviderRegistrationStatus,
} from '@aos/shared';

/*
  How the providers and applications area names codes on screen. Whole
  sentences, so each can be translated as one (claims-and-wording.md).
*/

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

/**
 * Stage names for when the destination pack has not loaded. The board and the
 * record show the pack's own names (`GET /applications/stages`) once it has.
 */
export const APPLICATION_STAGE_LABELS: Record<ApplicationStage, string> = {
  preparing: 'Preparing',
  submitted: 'Submitted',
  provider_gs_check: 'Provider GS check',
  conditional_offer: 'Conditional offer',
  unconditional_offer: 'Unconditional offer',
  accepted_deposit_paid: 'Accepted and deposit paid',
  coe_issued: 'CoE issued',
  deferred: 'Deferred',
  withdrawn: 'Withdrawn',
  rejected_by_provider: 'Rejected by provider',
  offer_lapsed: 'Offer lapsed',
};

export const APPLICATION_STAGE_TONES: Record<ApplicationStage, BadgeTone> = {
  preparing: 'neutral',
  submitted: 'primary',
  provider_gs_check: 'primary',
  conditional_offer: 'warning',
  unconditional_offer: 'success',
  accepted_deposit_paid: 'success',
  coe_issued: 'success',
  deferred: 'neutral',
  withdrawn: 'neutral',
  rejected_by_provider: 'danger',
  offer_lapsed: 'neutral',
};

/** Moves that end the application, or that only a manager can undo, ask first. */
export const APPLICATION_CONFIRM_STAGES: Partial<Record<ApplicationStage, string>> = {
  withdrawn: 'The application stops here. Only a manager can reopen it.',
  rejected_by_provider:
    'This records that the provider said no. It cannot be undone; a new application is started instead.',
  offer_lapsed:
    'This records that the offer expired. It cannot be undone; a new application is started instead.',
};

export const PROVIDER_CHANNEL_LABELS: Record<ProviderChannel, string> = {
  direct: 'Direct agreement',
  aggregator: 'Through an aggregator',
};

export const REGISTRATION_STATUS_LABELS: Record<ProviderRegistrationStatus, string> = {
  registered: 'Registered',
  not_registered: 'Not registered',
};

/** What each closed provider gate means, and what a person does to open it. */
export const PROVIDER_GATE_TEXT: Record<ProviderGate, { problem: string; fix: string }> = {
  provider_archived: {
    problem: 'This provider is archived.',
    fix: 'An owner or branch manager can restore it on the provider’s page.',
  },
  registration_missing: {
    problem: 'No registration check is recorded for this provider.',
    fix: 'An owner or branch manager checks the official register and records what it says.',
  },
  registration_not_registered: {
    problem: 'The last registration check found the provider not registered.',
    fix: 'Check the official register again. Applications stay closed while it says not registered.',
  },
  registration_out_of_date: {
    problem: `The last registration check is more than ${String(REGISTRATION_CHECK_MAX_AGE_DAYS)} days old.`,
    fix: 'An owner or branch manager checks the official register again and records the new check.',
  },
  agreement_missing: {
    problem: 'No agreement with this provider is recorded.',
    fix: 'An owner or branch manager records when the agreement starts, on the provider’s page.',
  },
  agreement_not_in_force: {
    problem: 'The agreement with this provider is not in force today.',
    fix: 'If a new agreement is signed, an owner or branch manager records its dates.',
  },
};

/** Pack field names, in the words a provider's form uses. */
export const PACK_FIELD_LABELS: Record<ApplicationPackField, string> = {
  'student.full_name': 'Full name',
  'student.date_of_birth': 'Date of birth (AD)',
  'student.passport_number': 'Passport number',
  'student.email': 'Email',
  'student.phone': 'Phone',
  'course.name': 'Course',
  'course.code': 'Course code',
  'course.intake': 'Intake',
  'provider.registration_code': 'Provider registration code',
  'application.external_reference': 'Provider’s application ID',
};
