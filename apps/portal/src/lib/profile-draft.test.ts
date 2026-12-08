import type { PortalProfile } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import { syntheticProfile } from '@/test/synthetic/portal';
import { checkDraft, EMPTY_ROWS, toDraft, type ProfileDraft } from './profile-draft';

function draftOf(profile: PortalProfile = syntheticProfile): ProfileDraft {
  return toDraft(profile);
}

describe('checkDraft', () => {
  it('gives back the saved profile unchanged', () => {
    const check = checkDraft(draftOf());
    expect(check).toEqual({
      ok: true,
      body: {
        sponsors: syntheticProfile.sponsors,
        education: syntheticProfile.education,
        work: syntheticProfile.work,
        tests: syntheticProfile.tests,
        travel: syntheticProfile.travel,
        visaHistory: syntheticProfile.visaHistory,
      },
    });
  });

  it('asks for the fields of a new empty row', () => {
    const draft = draftOf();
    draft.sponsors.push(EMPTY_ROWS.sponsors());
    const index = draft.sponsors.length - 1;
    expect(checkDraft(draft)).toMatchObject({
      ok: false,
      errors: {
        [`sponsors.${index}.name`]: 'required',
        [`sponsors.${index}.relationship`]: 'required',
        [`sponsors.${index}.phone`]: 'required',
      },
    });
  });

  it.each([
    ['travel', 'year', 'twenty', 'year'],
    ['work', 'from', '2024/03', 'month'],
  ] as const)('refuses %s %s written as "%s"', (list, field, value, words) => {
    const draft = draftOf();
    const row = draft[list][0];
    if (!row) throw new Error('The synthetic profile needs a row in each list');
    Object.assign(row, { [field]: value });
    expect(checkDraft(draft)).toMatchObject({
      ok: false,
      errors: { [`${list}.0.${field}`]: words },
    });
  });

  it('refuses a job that ends before it starts', () => {
    const draft = draftOf();
    Object.assign(draft.work[0] ?? {}, { from: '2024-05', to: '2024-01' });
    expect(checkDraft(draft)).toMatchObject({ ok: false, errors: { 'work.0.to': 'order' } });
  });

  it('sends an empty year completed as still studying', () => {
    const draft = draftOf();
    Object.assign(draft.education[0] ?? {}, { yearCompleted: '' });
    const check = checkDraft(draft);
    expect(check.ok && check.body.education[0]?.yearCompleted).toBeNull();
  });

  it('drops a refusal note when the visa was not refused', () => {
    const draft = draftOf();
    Object.assign(draft.visaHistory[0] ?? {}, {
      outcome: 'granted',
      refusalNote: 'Synthetic note',
    });
    const check = checkDraft(draft);
    expect(check.ok && check.body.visaHistory[0]?.refusalNote).toBeNull();
  });
});
