import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PackLibrary } from '@aos/shared/packs';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import {
  feeScheduleText,
  NO_DESTINATION,
  NO_FEE_SCHEDULE,
  requirementsText,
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

describe('requirementsText', () => {
  it('names each pack with its version, review state and review date', () => {
    const text = requirementsText(packs, 'AU', '2026-12-09');
    expect(text).toMatch(/^Documents listed by the country packs np \S+ \(/);
    expect(text).toContain('next review');
    expect(text).toContain('- Passport');
  });

  it('marks a document required only by a condition as for some files', () => {
    expect(requirementsText(packs, 'AU', '2026-12-09')).toMatch(/\(for some files only\)/);
  });

  it('says a pack is past its review date', () => {
    expect(requirementsText(packs, 'AU', '2099-01-01')).toContain('PAST ITS REVIEW DATE');
  });

  it.each([null, 'ZZ'])('tells the model to name no document for destination %s', (destination) => {
    expect(requirementsText(packs, destination, '2026-12-09')).toBe(NO_DESTINATION);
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
});
