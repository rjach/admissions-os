import { isNocChecklistRule, type ToolFee, type ToolPack, type ToolReference } from '@aos/shared';
import type { CountryPack, PackLibrary } from '@aos/shared/packs';

const NOC_PACK = 'np';
const VISA_PACK = 'au';
const NOC_FEE_FIGURE = 'np.noc.fee';
const VISA_CHARGE_FIGURE = 'au.vac.primary';
/** The certificate itself is on the student's checklist, but is not something to bring for it. */
const NOC_DOCUMENT_TYPE = 'np.noc';

function requirePack(packs: PackLibrary, code: string): CountryPack {
  const pack = packs.countries.get(code);
  if (!pack) throw new Error(`Country pack "${code}" is not loaded`);
  return pack;
}

function toPack(pack: CountryPack, today: string): ToolPack {
  const { name_en, version, status, next_review } = pack.manifest;
  // ISO dates sort as text in date order.
  return {
    name: name_en,
    version,
    status,
    nextReview: next_review,
    reviewOverdue: next_review < today,
  };
}

function sourcesFor(pack: CountryPack, ids: Iterable<string>): ToolReference['noc']['sources'] {
  const wanted = new Set(ids);
  return pack.sources
    .filter((source) => wanted.has(source.id))
    .map((source) => ({
      id: source.id,
      title: source.title_en,
      type: source.type,
      urls: source.urls,
    }));
}

/**
 * A low-confidence or disputed figure is never shown as a fee. The pack note
 * stays behind: it is written for maintainers and can name unconfirmed amounts.
 */
function feeFrom(pack: CountryPack, code: string): { fee: ToolFee; sourceIds: string[] } {
  const figure = pack.figures.find((candidate) => candidate.code === code);
  if (figure?.value?.kind !== 'money' || figure.confidence === 'L') {
    return { fee: null, sourceIds: figure?.source_ids ?? [] };
  }
  return {
    fee: {
      amountMinor: figure.value.amount_minor,
      currency: figure.value.currency,
      effectiveFrom: figure.effective_from ?? null,
      retrievedOn: figure.retrieved_on,
    },
    sourceIds: figure.source_ids,
  };
}

function readNoc(packs: PackLibrary, today: string): ToolReference['noc'] {
  const pack = requirePack(packs, NOC_PACK);
  const rules = pack.checklistRules.filter(
    (rule) => isNocChecklistRule(rule.id) && rule.require.document_type !== NOC_DOCUMENT_TYPE,
  );
  const names = new Map(pack.documentTypes.map((type) => [type.code, type.name_en]));
  const { fee, sourceIds } = feeFrom(pack, NOC_FEE_FIGURE);
  return {
    pack: toPack(pack, today),
    documents: rules.map((rule) => ({
      documentType: rule.require.document_type,
      name: names.get(rule.require.document_type) ?? rule.require.document_type,
      onlyWhen: rule.when ? rule.reason_en : null,
    })),
    fee,
    sources: sourcesFor(pack, [...rules.flatMap((rule) => rule.source_ids), ...sourceIds]),
  };
}

function readVisaCharge(packs: PackLibrary, today: string): ToolReference['visaCharge'] {
  const pack = requirePack(packs, VISA_PACK);
  const { fee, sourceIds } = feeFrom(pack, VISA_CHARGE_FIGURE);
  return { pack: toPack(pack, today), fee, sources: sourcesFor(pack, sourceIds) };
}

/**
 * The pack lookups behind `/tools`.
 *
 * @param packs - The validated country packs
 * @param today - ISO date, to tell whether a pack is past its review date
 */
export function readToolReference(packs: PackLibrary, today: string): ToolReference {
  return { noc: readNoc(packs, today), visaCharge: readVisaCharge(packs, today) };
}
