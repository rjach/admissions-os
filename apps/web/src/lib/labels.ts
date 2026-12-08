import type {
  CONTACT_CHANNELS,
  DESTINATION_COUNTRIES,
  LEAD_SOURCES,
  LeadStage,
  NOTE_KINDS,
  PREFERRED_LANGUAGES,
  STUDY_LEVELS,
  StudentStage,
} from '@aos/shared';

/**
 * How codes from the API are named on screen. Whole phrases, so each can be
 * translated as one (see claims-and-wording.md, Nepali text).
 */

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  converted: 'Converted',
  lost: 'Lost',
};

export const LEAD_STAGE_TONES: Record<LeadStage, BadgeTone> = {
  new: 'primary',
  contacted: 'warning',
  qualified: 'success',
  converted: 'neutral',
  lost: 'neutral',
};

export const LEAD_SOURCE_LABELS: Record<(typeof LEAD_SOURCES)[number], string> = {
  walk_in: 'Walk-in',
  phone: 'Phone call',
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  website: 'Website',
  referral: 'Referral',
  other: 'Other',
};

export const CONTACT_CHANNEL_LABELS: Record<(typeof CONTACT_CHANNELS)[number], string> = {
  phone: 'Phone call',
  whatsapp: 'WhatsApp',
  walk_in: 'Visit',
  email: 'Email',
  other: 'Other',
};

export const STUDENT_STAGE_LABELS: Record<StudentStage, string> = {
  onboarding: 'Onboarding',
  documents: 'Documents',
  applications: 'Applications',
  enrolment: 'Enrolment',
  visa: 'Visa',
  pre_departure: 'Pre-departure',
  abroad: 'Abroad',
  completed: 'Completed',
  withdrawn: 'Withdrawn',
};

export const STUDENT_STAGE_TONES: Record<StudentStage, BadgeTone> = {
  onboarding: 'primary',
  documents: 'warning',
  applications: 'primary',
  enrolment: 'primary',
  visa: 'warning',
  pre_departure: 'success',
  abroad: 'success',
  completed: 'neutral',
  withdrawn: 'neutral',
};

export const STUDY_LEVEL_LABELS: Record<(typeof STUDY_LEVELS)[number], string> = {
  english: 'English language',
  vocational: 'Vocational',
  diploma: 'Diploma',
  bachelor: 'Bachelor',
  master: 'Master',
  doctorate: 'Doctorate',
  other: 'Other',
};

export const LANGUAGE_LABELS: Record<(typeof PREFERRED_LANGUAGES)[number], string> = {
  en: 'English',
  ne: 'Nepali',
};

export const DESTINATION_LABELS: Record<(typeof DESTINATION_COUNTRIES)[number], string> = {
  AU: 'Australia',
};

export const NOTE_KIND_LABELS: Record<(typeof NOTE_KINDS)[number], string> = {
  note: 'Note',
  advice: 'Advice given',
  contact: 'Contact',
};

/** Audit actions that appear on a student's timeline, as sentences about what happened. */
const TIMELINE_ACTION_LABELS: Record<string, string> = {
  'student.create': 'Added the student',
  'student.update': 'Changed the profile',
  'student.assign': 'Changed who works on this student',
  'student.reveal_passport_number': 'Viewed the passport number',
  'student.reveal_date_of_birth': 'Viewed the date of birth',
  'lead.convert': 'Converted the enquiry to a student',
  'note.create': 'Added a note',
  // Student portal (area 8): only events recorded against the student appear here.
  'portal.invite': 'Invited the student to the portal',
  'portal.disable': 'Disabled portal access',
  'consent.record': 'Recorded a paper consent',
  'consent.give': 'Gave consent in the portal',
  'consent.withdraw': 'Withdrew consent in the portal',
  'consent.ai_change': 'Changed the AI reading choice in the portal',
  'student_profile.update': 'Saved their profile in the portal',
  'student_profile.read_own': 'Opened their profile in the portal',
  'student_profile.reveal_visa_history': 'Viewed the visa history',
  'student.language_change': 'Changed the portal language',
  'privacy.export': 'Downloaded their own data from the portal',
};

/** @returns the sentence for an audit action, or a neutral one for an action not listed yet */
export function timelineActionLabel(action: string): string {
  return TIMELINE_ACTION_LABELS[action] ?? 'Changed the record';
}

/**
 * Options for a Select, in the order of the codes. Built on demand, not at
 * module load: the frontend rules ask for no work at the top level.
 */
export function optionsOf<Code extends string>(
  codes: readonly Code[],
  labels: Record<Code, string>,
): { value: Code; label: string }[] {
  return codes.map((code) => ({ value: code, label: labels[code] }));
}

/**
 * A label as it reads inside a sentence: "Provider GS check" becomes
 * "provider GS check". Only the first letter changes, so acronyms later in
 * the label stay; a first word that is itself an acronym ("CoE issued") is
 * left as it is.
 */
export function inSentence(label: string): string {
  const firstWord = label.split(' ')[0] ?? '';
  if (/[A-Z]/.test(firstWord.slice(1))) return label;
  return label.charAt(0).toLowerCase() + label.slice(1);
}
