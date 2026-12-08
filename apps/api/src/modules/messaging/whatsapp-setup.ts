import { createFakeWhatsAppGateway } from './fake-whatsapp-gateway';
import { createMetaGraphGateway } from './meta-graph-gateway';
import type { WhatsAppGateway } from './whatsapp-gateway';
import { deriveWhatsAppTokenKey, type WhatsAppTokenKey } from './whatsapp-token';

/**
 * Everything the WhatsApp routes and jobs need, built once at start-up from
 * configuration. `off` when WhatsApp is not set up (production without
 * `WHATSAPP_MODE`): connecting answers `unavailable` and the webhook refuses
 * every request, because there is no app secret to check a signature against.
 */
export type WhatsAppSetup =
  | { mode: 'off' }
  | {
      mode: 'fake' | 'meta';
      gateway: WhatsAppGateway;
      /** Checks webhook signatures. */
      appSecret: string;
      /** Meta sends it back on the webhook handshake. */
      verifyToken: string;
      tokenKey: WhatsAppTokenKey;
      /** `{origin}/api/webhooks/whatsapp/{orgId}` is each organisation's callback URL. */
      callbackOrigin: string;
      /** Where Meta's dialog sends the popup back: the staff app's callback page. */
      redirectUri: string;
    };

/** The staff app's page that receives the code and state and posts them to the API. */
export const CONNECT_CALLBACK_PATH = '/settings/whatsapp/callback';
/** Each organisation's webhook path, below the API prefix. */
export const WEBHOOK_BASE_PATH = '/api/webhooks/whatsapp';

/** What start-up reads from configuration. The names are config/env.ts's. */
export interface WhatsAppSettings {
  WHATSAPP_MODE: 'fake' | 'meta' | 'off';
  WHATSAPP_APP_ID?: string | undefined;
  WHATSAPP_APP_SECRET?: string | undefined;
  WHATSAPP_CONFIG_ID?: string | undefined;
  WHATSAPP_GRAPH_VERSION?: string | undefined;
  WHATSAPP_WEBHOOK_VERIFY_TOKEN?: string | undefined;
  WHATSAPP_TOKEN_KEY?: Buffer | undefined;
  PUBLIC_API_ORIGIN?: string | undefined;
  WEB_ORIGIN: string;
  PORT: number;
}

/**
 * @param settings - From loadEnv
 * @param fetchImpl - The platform fetch
 * @returns The setup, or `off`
 * @throws Error when meta mode lacks a key. config/env.ts refuses that first
 */
export function createWhatsAppSetup(
  settings: WhatsAppSettings,
  fetchImpl: typeof fetch,
): WhatsAppSetup {
  if (settings.WHATSAPP_MODE === 'off') return { mode: 'off' };
  const { WHATSAPP_APP_SECRET: appSecret, WHATSAPP_WEBHOOK_VERIFY_TOKEN: verifyToken } = settings;
  const tokenKey = settings.WHATSAPP_TOKEN_KEY;
  if (!appSecret || !verifyToken || !tokenKey) {
    throw new Error('WhatsApp is on but its secrets are missing.');
  }
  const shared = {
    appSecret,
    verifyToken,
    tokenKey: deriveWhatsAppTokenKey(tokenKey),
    redirectUri: new URL(CONNECT_CALLBACK_PATH, settings.WEB_ORIGIN).toString(),
  };
  if (settings.WHATSAPP_MODE === 'fake') {
    return {
      mode: 'fake',
      gateway: createFakeWhatsAppGateway(),
      callbackOrigin: settings.PUBLIC_API_ORIGIN ?? `http://localhost:${settings.PORT.toString()}`,
      ...shared,
    };
  }
  const { WHATSAPP_APP_ID, WHATSAPP_CONFIG_ID, WHATSAPP_GRAPH_VERSION, PUBLIC_API_ORIGIN } =
    settings;
  if (!WHATSAPP_APP_ID || !WHATSAPP_CONFIG_ID || !WHATSAPP_GRAPH_VERSION || !PUBLIC_API_ORIGIN) {
    throw new Error('WHATSAPP_MODE is meta but a Meta setting is missing.');
  }
  return {
    mode: 'meta',
    gateway: createMetaGraphGateway({
      appId: WHATSAPP_APP_ID,
      appSecret,
      configId: WHATSAPP_CONFIG_ID,
      graphVersion: WHATSAPP_GRAPH_VERSION,
      fetch: fetchImpl,
    }),
    callbackOrigin: PUBLIC_API_ORIGIN,
    ...shared,
  };
}

/**
 * The callback URL Meta is told to send this organisation's events to.
 *
 * @param callbackOrigin - From the setup
 * @param orgId - The organisation, from the actor
 */
export function webhookCallbackUrl(callbackOrigin: string, orgId: string): string {
  return new URL(`${WEBHOOK_BASE_PATH}/${orgId}`, callbackOrigin).toString();
}
