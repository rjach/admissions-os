import { defineJob } from '../../platform/jobs';

/** One accepted webhook delivery for one number: writes its leads, conversations and messages. */
export const WHATSAPP_INBOUND_JOB = defineJob({
  kind: 'whatsapp.inbound',
  payloadIds: ['eventId'],
  resourceType: 'whatsapp_webhook_event',
  resourceKey: 'eventId',
  maxAttempts: 5,
});

/** One connect attempt: exchanges Meta's code, stores the numbers and subscribes the app. */
export const WHATSAPP_CONNECT_JOB = defineJob({
  kind: 'whatsapp.connect',
  payloadIds: ['attemptId'],
  resourceType: 'whatsapp_connect_attempt',
  resourceKey: 'attemptId',
  maxAttempts: 3,
});
