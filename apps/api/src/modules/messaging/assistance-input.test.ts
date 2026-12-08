import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PackLibrary } from '@aos/shared/packs';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import {
  feeScheduleText,
  NO_DESTINATION,
  NO_FEE_SCHEDULE,
  PACK_NOT_CURRENT,
  requirementsGrounding,
  transcriptLines,
} from './assistance-input';

const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));

let packs: PackLibrary;

beforeAll(async () => {
  packs = await loadPackLibrary(PACKS_DIRECTORY);
});

describe('feeScheduleText', () => {
  it('lists each fee in rupees with whether VAT applies', () => {
    const text = feeScheduleText([
      { name: 'Synthetic service', description: null, amountMinor: 2_500_000, vatApplies: true },
      {
        name: 'Synthetic file fee',
        description: 'Synthetic\ndescription',
        amountMinor: 100_000,
        vatApplies: false,
      },
    ]);
    expect(text).toContain('- Synthetic service: Rs 25,000.00 (VAT applies)');
    expect(text).toContain('- Synthetic file fee: Rs 1,000.00. Synthetic description');
  });

  it('tells the model to state no fee when no schedule is recorded', () => {
    expect(feeScheduleText([])).toBe(NO_FEE_SCHEDULE);
  });
});

/** The real packs with every manifest marked released, to reach the path for current packs. */
function released(library: PackLibrary): PackLibrary {
  return {
    countries: new Map(
      [...library.countries].map(([code, pack]) => [
        code,
        { ...pack, manifest: { ...pack.manifest, status: 'released' as const } },
      ]),
    ),
    corridors: new Map(
      [...library.corridors].map(([code, pack]) => [
        code,
        { ...pack, manifest: { ...pack.manifest, status: 'released' as const } },
      ]),
    ),
  };
}

describe('requirementsGrounding', () => {
  it('names each current pack with its version, review state and review date', () => {
    const { text } = requirementsGrounding(released(packs), 'AU', '2026-12-09');
    expect(text).toMatch(/^Documents listed by the country packs np \S+ \(released, next review/);
    expect(text).toContain('- Passport');
  });

  it('marks a document required only by a condition as for some files', () => {
    expect(requirementsGrounding(released(packs), 'AU', '2026-12-09').text).toMatch(
      /\(for some files only\)/,
    );
  });

  it('tells the model to name no document when a pack is a draft', () => {
    const { text } = requirementsGrounding(packs, 'AU', '2026-12-09');
    expect(text).toBe(PACK_NOT_CURRENT);
    expect(text).not.toContain('Passport');
  });

  it('tells the model to name no document when a released pack is past its review date', () => {
    expect(requirementsGrounding(released(packs), 'AU', '2099-01-01').text).toBe(PACK_NOT_CURRENT);
  });

  it('returns the packs used with their review state, whether or not they are current', () => {
    const { packs: used } = requirementsGrounding(packs, 'AU', '2026-12-09');
    expect(used.map((pack) => pack.code)).toEqual(['np', 'au', 'np-au']);
    expect(used.every((pack) => pack.status === 'draft' && pack.nextReview.length === 10)).toBe(
      true,
    );
  });

  it.each([null, 'ZZ'])('tells the model to name no document for destination %s', (destination) => {
    expect(requirementsGrounding(packs, destination, '2026-12-09')).toEqual({
      text: NO_DESTINATION,
      packs: [],
    });
  });
});

describe('transcriptLines', () => {
  it('labels the contact and staff, and notes media without content', () => {
    expect(
      transcriptLines([
        { direction: 'inbound', type: 'text', text: 'Synthetic question' },
        { direction: 'inbound', type: 'document', text: null },
        { direction: 'outbound', type: 'text', text: 'Synthetic answer' },
        { direction: 'inbound', type: 'other', text: null },
      ]),
    ).toEqual([
      { from: 'contact', text: 'Synthetic question' },
      { from: 'contact', text: '[sent a document in chat]' },
      { from: 'staff', text: 'Synthetic answer' },
    ]);
  });

  it('notes a voice message without its content', () => {
    expect(transcriptLines([{ direction: 'inbound', type: 'audio', text: null }])).toEqual([
      { from: 'contact', text: '[sent a voice message]' },
    ]);
  });
});
