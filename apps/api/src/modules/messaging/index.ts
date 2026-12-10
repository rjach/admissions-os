import type { PackLibrary } from '@aos/shared/packs';
import type { AiGatewayDeps } from '../ai';
import type { RegisteredJob } from '../../platform/jobs';
import type { FieldKey } from '../../platform/field-encryption';
import type { RegisteredRoute } from '../../platform/http/route';
import type { Clock } from '../../platform/auth/session';
import { whatsAppAssistJob } from './assist-job';
import { whatsAppConnectJob } from './connect-job';
import { inboxRoutes } from './inbox.routes';
import { whatsAppInboundJob } from './inbound-job';
import { whatsAppSendJob } from './send-job';
import { whatsAppTemplateSyncJob } from './template-sync-job';
import { whatsAppSettingsRoutes } from './settings.routes';
import { whatsAppWebhookRoutes } from './webhook.routes';
import type { WhatsAppSetup } from './whatsapp-setup';

export {
  createFakeWhatsAppGateway,
  fakeNumberForCode,
  type FakeWhatsAppGateway,
} from './fake-whatsapp-gateway';
export { META_SIGNATURE_HEADER, signLikeMeta } from './meta-signature';
export {
  WHATSAPP_ASSIST_JOB,
  WHATSAPP_CONNECT_JOB,
  WHATSAPP_INBOUND_JOB,
  WHATSAPP_SEND_JOB,
  WHATSAPP_TEMPLATE_SYNC_JOB,
} from './messaging-job-kinds';
export { createWhatsAppSetup, webhookCallbackUrl, type WhatsAppSetup } from './whatsapp-setup';
export { deriveWhatsAppTokenKey } from './whatsapp-token';

export interface MessagingDependencies {
  setup: WhatsAppSetup;
  fieldKey: FieldKey;
  clock: Clock;
  /** PORTAL_ORIGIN: the upload link button sends the portal's sign-in link. */
  portalOrigin?: string | undefined;
  /** The AI gateway, for suggestions. Absent: they answer `ai_unavailable`. */
  ai?: AiGatewayDeps | undefined;
}

/**
 * The WhatsApp routes: Meta's webhook, `/settings/whatsapp` and `/inbox`.
 *
 * @returns The routes, for routes.ts
 */
export function messagingRoutes(dependencies: MessagingDependencies): RegisteredRoute[] {
  return [
    ...whatsAppWebhookRoutes(dependencies),
    ...whatsAppSettingsRoutes(dependencies),
    ...inboxRoutes({
      clock: dependencies.clock,
      portalOrigin: dependencies.portalOrigin,
      ai: dependencies.ai,
    }),
  ];
}

/**
 * The WhatsApp jobs, for server.ts's job list.
 */
export function messagingJobs(dependencies: {
  setup: WhatsAppSetup;
  fieldKey: FieldKey;
  packs: PackLibrary;
  /** The AI gateway. Absent: suggestion jobs fail as not set up. */
  ai?: AiGatewayDeps | undefined;
}): RegisteredJob[] {
  return [
    whatsAppInboundJob(dependencies),
    whatsAppConnectJob(dependencies),
    whatsAppSendJob(dependencies),
    whatsAppTemplateSyncJob(dependencies),
    whatsAppAssistJob({ ai: dependencies.ai, packs: dependencies.packs }),
  ];
}
