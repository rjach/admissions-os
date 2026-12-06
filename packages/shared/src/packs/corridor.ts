import { type ChecklistRule, type PackLibrary } from './library';
import { type DocumentType, type PackManifest } from './schemas';

export interface PackVersion {
  code: string;
  version: string;
  /** A draft pack is shown as unreviewed wherever its output appears. */
  status: PackManifest['status'];
}

/** A rule together with the pack that states it. */
export interface CorridorRule {
  packCode: string;
  rule: ChecklistRule;
}

/** Everything needed to build one student's checklist for one corridor. */
export interface Corridor {
  code: string;
  manifests: readonly PackManifest[];
  packVersions: readonly PackVersion[];
  documentTypes: ReadonlyMap<string, DocumentType>;
  /** Source pack rules, then destination pack rules, then the overlay's. */
  rules: readonly CorridorRule[];
}

export type CorridorResult =
  { ok: true; corridor: Corridor } | { ok: false; reason: 'unknown_corridor' };

/**
 * Combines a source pack, a destination pack and their corridor overlay.
 * The library has already checked that every reference between them resolves.
 *
 * @param library - A library returned by parsePackLibrary
 * @param sourceCode - Source country pack code, for example `np`
 * @param destinationCode - Destination country pack code, for example `au`
 * @returns The corridor, or `unknown_corridor` when no overlay joins the two packs
 */
export function resolveCorridor(
  library: PackLibrary,
  sourceCode: string,
  destinationCode: string,
): CorridorResult {
  const overlay = library.corridors.get(`${sourceCode}-${destinationCode}`);
  const source = library.countries.get(sourceCode);
  const destination = library.countries.get(destinationCode);
  if (!overlay || !source || !destination) return { ok: false, reason: 'unknown_corridor' };

  const manifests = [source.manifest, destination.manifest, overlay.manifest];
  const tag =
    (packCode: string) =>
    (rule: ChecklistRule): CorridorRule => ({ packCode, rule });
  return {
    ok: true,
    corridor: {
      code: overlay.manifest.code,
      manifests,
      packVersions: manifests.map(({ code, version, status }) => ({ code, version, status })),
      documentTypes: new Map(
        [...source.documentTypes, ...destination.documentTypes].map((type) => [type.code, type]),
      ),
      rules: [
        ...source.checklistRules.map(tag(source.manifest.code)),
        ...destination.checklistRules.map(tag(destination.manifest.code)),
        ...overlay.checklistRules.map(tag(overlay.manifest.code)),
      ],
    },
  };
}

export interface PackReviewStatus {
  code: string;
  version: string;
  status: PackManifest['status'];
  nextReview: string;
  isPastReview: boolean;
}

/**
 * Says which packs are past their review date, so the product can show a
 * banner instead of presenting an old pack as current (docs/06, rule 3).
 *
 * @param manifests - The packs in use, for example `corridor.manifests`
 * @param today - Today's date as `YYYY-MM-DD` in UTC
 * @returns One status per pack, in the order given
 */
export function packReviewStatus(
  manifests: readonly PackManifest[],
  today: string,
): PackReviewStatus[] {
  return manifests.map((manifest) => ({
    code: manifest.code,
    version: manifest.version,
    status: manifest.status,
    nextReview: manifest.next_review,
    // ISO dates of equal length sort as text in date order.
    isPastReview: today > manifest.next_review,
  }));
}
