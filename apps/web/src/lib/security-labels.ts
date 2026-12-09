import type { OrganisationDataRequestStatus, SupportAccessState } from '@aos/shared';

/*
  How support access and organisation data request codes are named on
  screen. Whole phrases, so each can be translated as one.
*/

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const SUPPORT_STATE_LABELS: Record<SupportAccessState, string> = {
  requested: 'Waiting for you',
  active: 'Active',
  expired: 'Ended, time ran out',
  denied: 'Denied',
  ended: 'Ended early',
};

export const SUPPORT_STATE_TONES: Record<SupportAccessState, BadgeTone> = {
  requested: 'warning',
  active: 'primary',
  expired: 'neutral',
  denied: 'neutral',
  ended: 'neutral',
};

export const EXPORT_STATUS_LABELS: Record<OrganisationDataRequestStatus, string> = {
  requested: 'Waiting to start',
  in_progress: 'Being prepared',
  ready: 'Ready to download',
  completed: 'Expired, file deleted',
  withdrawn: 'Withdrawn',
  failed: 'Could not be prepared',
};

export const DELETION_STATUS_LABELS: Record<OrganisationDataRequestStatus, string> = {
  requested: 'Open',
  in_progress: 'In progress',
  ready: 'Ready',
  completed: 'Carried out',
  withdrawn: 'Withdrawn',
  failed: 'Failed',
};

export const DATA_REQUEST_TONES: Record<OrganisationDataRequestStatus, BadgeTone> = {
  requested: 'warning',
  in_progress: 'primary',
  ready: 'success',
  completed: 'neutral',
  withdrawn: 'neutral',
  failed: 'danger',
};

const MINUTES_PER_HOUR = 60;

/**
 * A length of access as people say it: "45 minutes", "1 hour", "2 hours 30 minutes".
 *
 * @param minutes - Whole minutes, 15 to 240
 */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  const rest = minutes % MINUTES_PER_HOUR;
  const hourText = hours === 1 ? '1 hour' : `${String(hours)} hours`;
  const minuteText = rest === 1 ? '1 minute' : `${String(rest)} minutes`;
  if (hours === 0) return minuteText;
  if (rest === 0) return hourText;
  return `${hourText} ${minuteText}`;
}
