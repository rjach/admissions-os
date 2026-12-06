import { describe, expect, it } from 'vitest';
import {
  EXTRACTION_FIELDS,
  FindingDecisionBodySchema,
  FINDINGS_DISCLAIMER_EN,
  isReadableDocumentType,
} from './document-ai';

describe('readable document types', () => {
  it('leave financial documents to a person', () => {
    expect(isReadableDocumentType('np.passport')).toBe(true);
    expect(isReadableDocumentType('np.bank_statement')).toBe(false);
    expect(isReadableDocumentType('constructor')).toBe(false);
  });

  it('label every field in plain words', () => {
    for (const field of Object.values(EXTRACTION_FIELDS))
      expect(field.labelEn.length).toBeGreaterThan(0);
  });
});

describe('FindingDecisionBodySchema', () => {
  it('accepts a decision with a reason', () => {
    expect(
      FindingDecisionBodySchema.safeParse({ outcome: 'accepted', reason: 'Proof on file' }).success,
    ).toBe(true);
  });

  it.each([
    [{ outcome: 'outdated', reason: 'Only the system outdates a finding' }],
    [{ outcome: 'resolved', reason: 'ok' }],
    [{ outcome: 'resolved', reason: 'Synthetic reason', orgId: 'aaaaaaaaaaaaaaaaaaaaaaaa' }],
  ])('refuses %o', (body) => {
    expect(FindingDecisionBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('FINDINGS_DISCLAIMER_EN', () => {
  it('says findings do not check authenticity', () => {
    expect(FINDINGS_DISCLAIMER_EN).toMatch(/do not check whether a document is authentic/);
  });
});
