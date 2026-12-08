import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * How a portal one-time code reaches the student (founder's decision, area 8).
 * Until area 12 adds an email vendor there is no real sender: outside
 * production a fake writes the code to a file in the temp folder, and in
 * production sign-in answers `unavailable`. The code is never logged.
 */

export interface PortalCodeMessage {
  orgId: string;
  accountId: string;
  /** Personal data. The address the code goes to. */
  email: string;
  code: string;
}

export interface PortalCodeSender {
  send(message: PortalCodeMessage): Promise<void>;
}

/** `file`: the development fake. `none`: no sender, so sign-in is unavailable. */
export const PORTAL_CODE_DELIVERIES = ['file', 'none'] as const;
export type PortalCodeDelivery = (typeof PORTAL_CODE_DELIVERIES)[number];

/** In the operating system's temp folder, one JSON line per code. */
export const PORTAL_CODE_FILE_NAME = 'aos-portal-codes.jsonl';
// Readable by the API's own user only.
const OWNER_ONLY = 0o600;
const PRODUCTION = 'production';

/**
 * The development fake. Writes `{accountId, code, at}`: never the email, so
 * the file holds no personal data, and never to a log.
 *
 * @param directory - Normally `os.tmpdir()`
 * @param clock - The current time
 */
export function createFileCodeSender(directory: string, clock: () => Date): PortalCodeSender {
  const path = join(directory, PORTAL_CODE_FILE_NAME);
  return {
    send: async ({ accountId, code }) => {
      const line = JSON.stringify({ accountId, code, at: clock().toISOString() });
      await appendFile(path, `${line}\n`, { encoding: 'utf8', mode: OWNER_ONLY });
    },
  };
}

/**
 * The sender for a configuration.
 *
 * @param delivery - From PORTAL_CODE_DELIVERY
 * @param nodeEnv - The environment name
 * @returns The sender, or null when codes cannot be sent
 * @throws Error when the fake is asked for in production. config/env.ts refuses it first
 */
export function portalCodeSenderFor(
  delivery: PortalCodeDelivery,
  options: { nodeEnv: string; directory: string; clock: () => Date },
): PortalCodeSender | null {
  if (delivery === 'none') return null;
  if (options.nodeEnv === PRODUCTION) {
    throw new Error('The file code sender is for development only and cannot run in production.');
  }
  return createFileCodeSender(options.directory, options.clock);
}
