import type { GlobalDb } from '../db/database';

/**
 * Feature flags and kill switches, set in the admin portal. Later code (the AI
 * gateway first, with keys such as `ai.document_extraction`) asks here before
 * doing the work.
 *
 * The rule: a feature is on for an organisation only when at least one flag
 * turns it on and no flag turns it off. Off always wins, so a global kill
 * switch stops a feature everywhere, a tenant kill switch stops it for one
 * organisation, and a feature nobody has switched on is off.
 */

/** Global flags store this in place of an organisation, so one unique index covers both scopes. */
export const GLOBAL_FLAG_TARGET = '';

/**
 * Decides from the flags that apply. Pure, so the rule is tested on its own.
 *
 * @param flags - The global flag and the organisation's flag for one key, if they exist
 */
export function decideFeature(flags: readonly { enabled: boolean }[]): boolean {
  return flags.length > 0 && flags.every((flag) => flag.enabled);
}

/**
 * Whether a feature is on for an organisation.
 *
 * @param globalDb - The global client (flags hold no tenant data)
 * @param key - The flag key, for example `ai.document_extraction`
 * @param orgId - The organisation the work is for
 * @returns true only when a flag turns the feature on and none turns it off
 */
export async function isFeatureEnabled(
  globalDb: GlobalDb,
  key: string,
  orgId: string,
): Promise<boolean> {
  const flags = await globalDb.featureFlag.findMany({
    where: { key, targetOrganisationId: { in: [GLOBAL_FLAG_TARGET, orgId] } },
    select: { enabled: true },
  });
  return decideFeature(flags);
}

/**
 * The rule for features that are off unless Admissions OS turns them on for
 * everyone and for the organisation (AI, founder decision of 6 December 2026):
 * on only when the global flag exists and is on, and the organisation's flag
 * exists and is on. A missing flag is off.
 *
 * @param flags - The flags for one key that apply: at most one global and one for the organisation
 */
export function decideGlobalAndTenant(
  flags: readonly { targetOrganisationId: string; enabled: boolean }[],
): boolean {
  const global = flags.find((flag) => flag.targetOrganisationId === GLOBAL_FLAG_TARGET);
  const tenant = flags.find((flag) => flag.targetOrganisationId !== GLOBAL_FLAG_TARGET);
  return global?.enabled === true && tenant?.enabled === true;
}

/**
 * Whether a feature under the global-and-tenant rule is on for one organisation.
 * Reads only the flag rows for that key and that organisation (or global).
 *
 * @param globalDb - The global client (flags hold no tenant data)
 * @param key - The flag key, for example `ai.document_reading`
 * @param orgId - The organisation the work is for
 * @returns true only when both flags exist and are on
 */
export async function isOnGloballyAndForTenant(
  globalDb: GlobalDb,
  key: string,
  orgId: string,
): Promise<boolean> {
  const flags = await globalDb.featureFlag.findMany({
    where: { key, targetOrganisationId: { in: [GLOBAL_FLAG_TARGET, orgId] } },
    select: { targetOrganisationId: true, enabled: true },
  });
  return decideGlobalAndTenant(flags);
}
