import { createHash } from 'node:crypto';

/**
 * Checks a new password against the Have I Been Pwned breach list using its
 * k-anonymity range API: only the first five characters of the password's
 * SHA-1 hash leave the server, never the password or the full hash.
 */

const RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const PREFIX_LENGTH = 5;
const TIMEOUT_MS = 2000;

export type BreachCheck = (password: string) => Promise<boolean>;

interface BreachCheckDependencies {
  enabled: boolean;
  fetch: typeof fetch;
  logger: { warn: (context: object, message: string) => void };
}

function suffixFoundInRange(range: string, suffix: string): boolean {
  for (const line of range.split('\n')) {
    const [candidate, count] = line.trim().split(':');
    // Padding rows (added so the response size reveals nothing) have a count of zero.
    if (candidate === suffix && Number(count) > 0) return true;
  }
  return false;
}

/**
 * Builds the breach check.
 *
 * @param dependencies - Whether it is on, the fetch to use, and a logger
 * @returns A function answering true when the password appears in a known breach.
 *   When the service cannot be reached it answers false and logs a warning: a
 *   third-party outage must not stop people setting a password.
 */
export function createBreachCheck(dependencies: BreachCheckDependencies): BreachCheck {
  return async (password) => {
    if (!dependencies.enabled) return false;
    const digest = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
    const prefix = digest.slice(0, PREFIX_LENGTH);
    const suffix = digest.slice(PREFIX_LENGTH);
    try {
      const response = await dependencies.fetch(`${RANGE_URL}${prefix}`, {
        headers: { 'Add-Padding': 'true' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        dependencies.logger.warn({ status: response.status }, 'breach check unavailable');
        return false;
      }
      return suffixFoundInRange(await response.text(), suffix);
    } catch {
      dependencies.logger.warn({}, 'breach check unavailable');
      return false;
    }
  };
}
