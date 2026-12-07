import type { CountryPack, PackLibrary } from '@aos/shared/packs';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import type { FieldKey } from '../../platform/field-encryption';

/** What a change to a visa case needs: the transaction, who acts, the time, packs and the field key. */
export interface VisaWork {
  db: TenantTransaction;
  actor: Actor;
  memberId: string;
  now: Date;
  packs: PackLibrary;
  fieldKey: FieldKey;
}

/**
 * The destination pack for a visa case.
 *
 * @throws Error when the pack is missing (a deployment fault, caught by the pack test)
 */
export function destinationPack(packs: PackLibrary, destinationCountry: string): CountryPack {
  const pack = packs.countries.get(destinationCountry.toLowerCase());
  if (!pack) throw new Error(`No pack for destination ${destinationCountry}`);
  return pack;
}
