import { type DemoOutcome } from './handle-demo-request';

export type DemoStatus = Exclude<DemoOutcome['kind'], 'sent'>;

/** What the person sees for each outcome, with or without JavaScript. */
export const DEMO_STATUS_MESSAGES: Record<DemoStatus, string> = {
  invalid: 'Some answers need another look. Check the fields marked below.',
  rate_limited: 'Too many requests from your connection. Please try again in a few minutes.',
  not_configured:
    'Demo requests cannot be sent from this site yet, so your request was not sent. Nothing you entered was kept. Please try again later.',
  send_failed:
    'We could not send your request just now. Nothing you entered was kept. Please try again in a few minutes.',
};

/** @returns true when the text is one of the statuses the demo page can show */
export function isDemoStatus(value: string | undefined): value is DemoStatus {
  return value !== undefined && value in DEMO_STATUS_MESSAGES;
}
