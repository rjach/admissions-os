import { describe, expect, it } from 'vitest';
import { safeParse } from 'zod/mini';
import {
  canMoveDataRequest,
  PROFILE_LIST_LIMITS,
  SignPortalAgreementBodySchema,
  UpdatePortalProfileBodySchema,
  type DataRequestStatus,
} from './portal';

const EMPTY_PROFILE = {
  sponsors: [],
  education: [],
  work: [],
  tests: [],
  travel: [],
  visaHistory: [],
};

const refusal = {
  country: 'Synthetic Country',
  visaType: 'Student',
  year: 2024,
  outcome: 'refused',
  refusalNote: 'Synthetic refusal note',
};

describe('UpdatePortalProfileBodySchema', () => {
  it('accepts empty lists', () => {
    expect(safeParse(UpdatePortalProfileBodySchema, EMPTY_PROFILE).success).toBe(true);
  });

  it('accepts a refusal note with a refused visa', () => {
    const body = { ...EMPTY_PROFILE, visaHistory: [refusal] };
    expect(safeParse(UpdatePortalProfileBodySchema, body).success).toBe(true);
  });

  it('refuses a refusal note with a granted visa', () => {
    const body = { ...EMPTY_PROFILE, visaHistory: [{ ...refusal, outcome: 'granted' }] };
    expect(safeParse(UpdatePortalProfileBodySchema, body).success).toBe(false);
  });

  it('refuses a job that ends before it starts', () => {
    const work = { employer: 'Synthetic Ltd', role: 'Clerk', from: '2024-05', to: '2024-04' };
    const body = { ...EMPTY_PROFILE, work: [work] };
    expect(safeParse(UpdatePortalProfileBodySchema, body).success).toBe(false);
  });

  it('refuses more entries than a list holds', () => {
    const trip = { country: 'Synthetic Country', purpose: 'Tourism', year: 2020 };
    const body = {
      ...EMPTY_PROFILE,
      travel: Array.from({ length: PROFILE_LIST_LIMITS.travel + 1 }, () => trip),
    };
    expect(safeParse(UpdatePortalProfileBodySchema, body).success).toBe(false);
  });

  it('refuses an unknown key, such as a student ID', () => {
    const body = { ...EMPTY_PROFILE, studentId: 'eeeeeeeeeeeeeeeeeeeeeeee' };
    expect(safeParse(UpdatePortalProfileBodySchema, body).success).toBe(false);
  });
});

describe('SignPortalAgreementBodySchema', () => {
  it('needs the tick that says the student read it', () => {
    const body = { typedName: 'Synthetic Student Zero', confirmRead: false };
    expect(safeParse(SignPortalAgreementBodySchema, body).success).toBe(false);
  });
});

describe('canMoveDataRequest', () => {
  it.each<[DataRequestStatus, DataRequestStatus, boolean]>([
    ['open', 'done', true],
    ['open', 'declined', true],
    ['done', 'declined', false],
    ['declined', 'open', false],
  ])('%s to %s is %s', (from, to, allowed) => {
    expect(canMoveDataRequest(from, to)).toBe(allowed);
  });
});
