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

/** One message a person pressed send on: calls Meta and records Meta's ID or the failure. */
export const WHATSAPP_SEND_JOB = defineJob({
  kind: 'whatsapp.send',
  payloadIds: ['messageId'],
  resourceType: 'message',
  resourceKey: 'messageId',
  // A second attempt only follows a crash or a lost lease mid-send. It does not call Meta
  // again (the first may have reached it); it marks the message `send_interrupted`.
  maxAttempts: 2,
});

/** One number's templates: lists them at Meta and replaces the synced copies. */
export const WHATSAPP_TEMPLATE_SYNC_JOB = defineJob({
  kind: 'whatsapp.template_sync',
  payloadIds: ['channelAccountId'],
  resourceType: 'channel_account',
  resourceKey: 'channelAccountId',
  maxAttempts: 3,
});

/** One AI suggestion: a reply draft or a summary, through modules/ai. */
export const WHATSAPP_ASSIST_JOB = defineJob({
  kind: 'whatsapp.assist',
  payloadIds: ['suggestionId'],
  resourceType: 'inbox_suggestion',
  resourceKey: 'suggestionId',
  maxAttempts: 2,
});
