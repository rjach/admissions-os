import type {
  FundsComponent,
  NocStatus,
  VisaLodgeGate,
  VisaRefusalCategory,
  VisaStage,
} from '@aos/shared';

/*
  How the visa area and the NOC name codes on screen. Stage names come from
  the destination pack (`GET /visa-cases/stages`), never from here. Whole
  sentences, so each can be translated as one. Nothing here predicts an
  outcome or advises on what to submit (claims-and-wording.md).
*/

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const VISA_STAGE_TONES: Record<VisaStage, BadgeTone> = {
  evidence_gathering: 'neutral',
  oshc_arranged: 'neutral',
  health_examination: 'neutral',
  biometrics: 'neutral',
  ready_to_lodge: 'primary',
  lodged: 'primary',
  further_information_requested: 'warning',
  granted: 'success',
  refused: 'danger',
  withdrawn: 'neutral',
};

/** Withdrawing ends the case for good, so it asks first. Granted and refused ask in their own forms. */
export const VISA_CONFIRM_STAGES: Partial<Record<VisaStage, string>> = {
  withdrawn:
    'The visa case closes and cannot be reopened. A new case needs another application at CoE issued.',
};

/** What each closed ready-to-lodge gate means, and what a person does to open it. */
export const VISA_LODGE_GATE_TEXT: Record<VisaLodgeGate, { problem: string; fix: string }> = {
  file_approval_missing: {
    problem: 'The student’s documents file is not approved.',
    fix: 'A documentation officer or manager approves the file from the student’s Documents tab.',
  },
  oshc_missing: {
    problem: 'No OSHC policy is recorded.',
    fix: 'Record the insurer and the policy dates under Key dates.',
  },
  health_examination_missing: {
    problem: 'No health examination is recorded.',
    fix: 'Record the examination date and reference under Key dates.',
  },
  biometrics_missing: {
    problem: 'No biometrics date is recorded.',
    fix: 'Record the date the biometrics were given under Key dates.',
  },
  funds_worksheet_missing: {
    problem: 'No funds worksheet is saved.',
    fix: 'Open the funds worksheet, enter the amounts and the evidence, and save it.',
  },
  funds_rate_missing: {
    problem: 'The funds worksheet has NPR evidence and no NPR to AUD rate.',
    fix: 'Enter the rate and the date you read it, then save the worksheet.',
  },
  funds_shortfall: {
    problem: 'The evidence on the saved funds worksheet is less than the amounts required.',
    fix: 'Check the amounts and evidence lines against the approved documents, then save the worksheet again.',
  },
  funds_evidence_changed: {
    problem:
      'A document used as evidence on the funds worksheet is no longer the approved version.',
    fix: 'Open the worksheet, check each evidence line and save it again.',
  },
  funds_pack_changed: {
    problem: 'The funds worksheet was saved with an earlier version of the country pack.',
    fix: 'Open the worksheet and save it again, so it uses the current pack figures.',
  },
};

/** Refusal categories, for the consultancy's own totals only. */
export const REFUSAL_CATEGORY_LABELS: Record<VisaRefusalCategory, string> = {
  genuine_student: 'Genuine student',
  financial_capacity: 'Financial capacity',
  english: 'English language',
  documents: 'Documents',
  health: 'Health',
  character: 'Character',
  other: 'Other',
};

export const FUNDS_COMPONENT_LABELS: Record<FundsComponent, string> = {
  living_student: 'Living costs: student',
  living_partner: 'Living costs: partner',
  living_child: 'Living costs: children',
  tuition_first_year: 'Tuition for the first 12 months',
  travel: 'Travel',
};

export const NOC_STATUS_LABELS: Record<NocStatus, string> = {
  applied: 'Applied',
  issued: 'Issued',
};

export const NOC_STATUS_TONES: Record<NocStatus, BadgeTone> = {
  applied: 'warning',
  issued: 'success',
};

/** Confidence tags on pack figures (country-rules-and-research.md). */
export const CONFIDENCE_LABELS: Record<string, string> = {
  H: 'High confidence: read from a primary source',
  M: 'Medium confidence: several secondary sources agree',
  L: 'Low confidence: a single secondary source or a conflict',
};

/** @returns the words for a confidence tag, or the tag itself for one not listed */
export function confidenceLabel(tag: string): string {
  return CONFIDENCE_LABELS[tag] ?? `Confidence ${tag}`;
}
