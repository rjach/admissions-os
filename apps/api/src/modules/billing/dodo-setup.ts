import { createDodoApiGateway } from './dodo-api-gateway';
import type { DodoGateway } from './dodo-gateway';
import { createFakeDodoGateway } from './fake-dodo-gateway';

/**
 * What the Dodo routes and jobs need, built once at start-up from
 * configuration. `off` in production until Dodo's written pre-approval and
 * the keys exist: checkout answers `unavailable` and the webhook refuses every
 * request, because there is no key to check a signature against.
 */
export type DodoSetup =
  | { mode: 'off' }
  | {
      mode: 'fake' | 'test' | 'live';
      gateway: DodoGateway;
      /** The webhook signing key: the base64 part of `whsec_...`, decoded. */
      webhookKey: Buffer;
      /** Where Dodo's checkout sends the browser back: the staff app's billing page. */
      returnUrl: string;
    };

/** The staff app's billing settings page. */
export const BILLING_RETURN_PATH = '/settings/billing';

/** What start-up reads from configuration. The names are config/env.ts's. */
export interface DodoSettings {
  DODO_MODE: 'fake' | 'test' | 'live' | 'off';
  DODO_API_KEY?: string | undefined;
  DODO_WEBHOOK_SECRET?: Buffer | undefined;
  WEB_ORIGIN: string;
}

/**
 * @param settings - From loadEnv
 * @param fetchImpl - The platform fetch
 * @returns The setup, or `off`
 * @throws Error when test or live mode lacks a key. config/env.ts refuses that first
 */
export function createDodoSetup(settings: DodoSettings, fetchImpl: typeof fetch): DodoSetup {
  if (settings.DODO_MODE === 'off') return { mode: 'off' };
  const webhookKey = settings.DODO_WEBHOOK_SECRET;
  if (!webhookKey) throw new Error('Dodo is on but its webhook secret is missing.');
  const returnUrl = new URL(BILLING_RETURN_PATH, settings.WEB_ORIGIN).toString();
  if (settings.DODO_MODE === 'fake') {
    return { mode: 'fake', gateway: createFakeDodoGateway(), webhookKey, returnUrl };
  }
  const apiKey = settings.DODO_API_KEY;
  if (!apiKey) throw new Error(`DODO_MODE is ${settings.DODO_MODE} but DODO_API_KEY is missing.`);
  return {
    mode: settings.DODO_MODE,
    gateway: createDodoApiGateway({ mode: settings.DODO_MODE, apiKey, fetch: fetchImpl }),
    webhookKey,
    returnUrl,
  };
}

/** The refusal every Dodo route gives while Dodo is off. */
export const DODO_UNAVAILABLE_MESSAGE =
  'Paying by card through Dodo is not available yet. Contact Admissions OS to pay another way';
