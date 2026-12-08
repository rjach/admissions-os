import type {
  CONSENT_CHANNELS,
  CONSENT_GIVERS,
  DATA_REQUEST_KINDS,
  DataRequestStatus,
  VISA_HISTORY_OUTCOMES,
} from '@aos/shared';

/*
  How portal codes are named on the staff side. Whole phrases, so each can be
  translated as one.
*/

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const CONSENT_GIVER_LABELS: Record<(typeof CONSENT_GIVERS)[number], string> = {
  student: 'The student',
  guardian: 'A parent or guardian',
};

export const CONSENT_CHANNEL_LABELS: Record<(typeof CONSENT_CHANNELS)[number], string> = {
  portal: 'In the student portal',
  paper: 'On paper, recorded by staff',
};

export const DATA_REQUEST_KIND_LABELS: Record<(typeof DATA_REQUEST_KINDS)[number], string> = {
  correction: 'Correction request',
  deletion: 'Deletion request',
};

export const DATA_REQUEST_STATUS_LABELS: Record<DataRequestStatus, string> = {
  open: 'Waiting for a decision',
  done: 'Done',
  declined: 'Declined',
};

export const DATA_REQUEST_STATUS_TONES: Record<DataRequestStatus, BadgeTone> = {
  open: 'warning',
  done: 'success',
  declined: 'neutral',
};

export const VISA_HISTORY_OUTCOME_LABELS: Record<(typeof VISA_HISTORY_OUTCOMES)[number], string> = {
  granted: 'Granted',
  refused: 'Refused',
  withdrawn: 'Withdrawn',
};

/** Said wherever a request can be decided: deciding records a decision and changes no data. */
/** Shown on a deletion request: the product cannot delete student records yet. */
export const DELETION_DECISION_WARNING =
  'The product cannot delete student records yet. Do not choose Done unless the information is gone; tell the student what is kept and why.';

export const DATA_REQUEST_DECISION_NOTE =
  'Deciding records your decision and the note the student reads. Nothing is corrected or deleted automatically: make a correction on the student’s record yourself. Deletion is not done from here.';
