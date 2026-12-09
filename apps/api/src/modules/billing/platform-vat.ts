import { VAT_RATE_FIGURE_CODE } from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import { AppError } from '../../platform/errors';

/**
 * The VAT rate on our own invoices to Nepali consultancies: the `np` pack's
 * `np.vat.standard_rate`, the same figure the consultancy's own invoices use
 * (area 6). Never a number in code: a missing figure, or a null one because
 * sources disagree, refuses the invoice.
 */

const SOURCE_PACK_CODE = 'np';

export interface PlatformVatTerms {
  rateBasisPoints: number;
  packCode: string;
  packVersion: string;
}

/** The refusal for VAT the pack cannot price. Same issues as area 6. */
export function platformVatUnavailable(): AppError {
  return new AppError(
    'conflict',
    'The VAT rate is not in the country pack yet, so our invoice cannot be priced',
    {
      issues: [
        { path: 'vat', message: 'vat_rate_unavailable' },
        { path: 'pack_figure', message: VAT_RATE_FIGURE_CODE },
      ],
    },
  );
}

/**
 * @param packs - The validated pack library
 * @returns The rate and the pack it came from
 * @throws AppError conflict (`vat_rate_unavailable`) when the pack has no settled rate
 * @throws Error when the `np` pack is missing (a deployment fault, caught by the pack test)
 */
export function platformVatTerms(packs: PackLibrary): PlatformVatTerms {
  const pack = packs.countries.get(SOURCE_PACK_CODE);
  if (!pack) throw new Error(`No pack ${SOURCE_PACK_CODE}`);
  const figure = pack.figures.find((candidate) => candidate.code === VAT_RATE_FIGURE_CODE);
  if (figure?.value?.kind !== 'rate') throw platformVatUnavailable();
  return {
    rateBasisPoints: figure.value.basis_points,
    packCode: pack.manifest.code,
    packVersion: pack.manifest.version,
  };
}
