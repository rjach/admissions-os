import type { RegisteredJob } from '../../platform/jobs';
import type { FieldKey } from '../../platform/field-encryption';
import type { RegisteredRoute } from '../../platform/http/route';
import type { Clock } from '../../platform/auth/session';
import { whatsAppConnectJob } from './connect-job';
import { whatsAppInboundJob } from './inbound-job';
import { whatsAppSettingsRoutes } from './settings.routes';
import { whatsAppWebhookRoutes } from './webhook.routes';
import type { WhatsAppSetup } from './whatsapp-setup';

export {
  createFakeWhatsAppGateway,
  fakeNumberForCode,
  type FakeWhatsAppGateway,
} from './fake-whatsapp-gateway';
export { META_SIGNATURE_HEADER, signLikeMeta } from './meta-signature';
export { WHATSAPP_CONNECT_JOB, WHATSAPP_INBOUND_JOB } from './messaging-job-kinds';
export { createWhatsAppSetup, webhookCallbackUrl, type WhatsAppSetup } from './whatsapp-setup';
export { deriveWhatsAppTokenKey } from './whatsapp-token';

export interface MessagingDependencies {
  setup: WhatsAppSetup;
  fieldKey: FieldKey;
  clock: Clock;
}

/**
 * The WhatsApp routes: Meta's webhook and `/settings/whatsapp`.
 *
 * @returns The routes, for routes.ts
 */
export function messagingRoutes(dependencies: MessagingDependencies): RegisteredRoute[] {
  return [...whatsAppWebhookRoutes(dependencies), ...whatsAppSettingsRoutes(dependencies)];
}

/**
 * The WhatsApp jobs, for server.ts's job list.
 */
export function messagingJobs(dependencies: {
  setup: WhatsAppSetup;
  fieldKey: FieldKey;
}): RegisteredJob[] {
  return [whatsAppInboundJob(dependencies), whatsAppConnectJob(dependencies)];
}
