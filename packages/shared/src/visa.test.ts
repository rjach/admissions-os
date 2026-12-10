import { describe, expect, it } from 'vitest';
import { PERMISSIONS, type Role } from './permissions';
import { canMoveStage, nextStages } from './stage-machine';
import {
  ChangeVisaStageBodySchema,
  UpdateVisaCaseBodySchema,
  VISA_CLOSED_STAGES,
  VISA_PREPARATION_STAGES,
  VISA_SIGN_OFF_ROLES,
  VISA_STAGE_MACHINE,
  VISA_STAGES,
  type VisaStage,
} from './visa';

describe('VISA_STAGE_MACHINE', () => {
  it('has a row for every stage', () => {
    expect(Object.keys(VISA_STAGE_MACHINE).sort()).toEqual([...VISA_STAGES].sort());
  });

  it.each(
    VISA_PREPARATION_STAGES.flatMap((from) =>
      VISA_PREPARATION_STAGES.filter((to) => to !== from).map((to) => [from, to] as const),
    ),
  )('lets a counsellor move %s -> %s', (from, to) => {
    expect(canMoveStage(VISA_STAGE_MACHINE, from, to, 'counsellor')).toBe(true);
  });

  it.each<[VisaStage, VisaStage, Role]>([
    ['biometrics', 'ready_to_lodge', 'documentation_officer'],
    ['evidence_gathering', 'ready_to_lodge', 'branch_manager'],
    ['ready_to_lodge', 'lodged', 'counsellor'],
    ['ready_to_lodge', 'evidence_gathering', 'documentation_officer'],
    ['lodged', 'further_information_requested', 'documentation_officer'],
    ['lodged', 'granted', 'counsellor'],
    ['lodged', 'refused', 'documentation_officer'],
    ['further_information_requested', 'lodged', 'counsellor'],
    ['further_information_requested', 'granted', 'documentation_officer'],
    ['further_information_requested', 'refused', 'documentation_officer'],
    ['oshc_arranged', 'withdrawn', 'counsellor'],
    ['lodged', 'withdrawn', 'branch_manager'],
  ])('allows %s -> %s for a %s', (from, to, role) => {
    expect(canMoveStage(VISA_STAGE_MACHINE, from, to, role)).toBe(true);
  });

  it.each<[VisaStage, VisaStage, Role]>([
    ['biometrics', 'ready_to_lodge', 'counsellor'],
    ['evidence_gathering', 'lodged', 'owner'],
    ['biometrics', 'granted', 'owner'],
    ['ready_to_lodge', 'granted', 'owner'],
    ['lodged', 'withdrawn', 'documentation_officer'],
    ['lodged', 'ready_to_lodge', 'owner'],
  ])('refuses %s -> %s for a %s', (from, to, role) => {
    expect(canMoveStage(VISA_STAGE_MACHINE, from, to, role)).toBe(false);
  });

  it.each(VISA_CLOSED_STAGES)('treats %s as final', (stage) => {
    expect(nextStages(VISA_STAGE_MACHINE, stage, 'owner')).toEqual([]);
  });

  it('gives the move to ready to lodge only to the roles that may sign off', () => {
    const signers = new Set<Role>(VISA_SIGN_OFF_ROLES);
    for (const from of VISA_STAGES) {
      for (const move of VISA_STAGE_MACHINE[from]) {
        if (move.to === 'ready_to_lodge') expect(new Set(move.roles)).toEqual(signers);
      }
    }
    expect(new Set<Role>(PERMISSIONS['visa.sign_off'])).toEqual(signers);
  });
});

describe('ChangeVisaStageBodySchema', () => {
  it.each<[string, Record<string, unknown>]>([
    ['further information without a deadline', { stage: 'further_information_requested' }],
    ['a grant without its dates', { stage: 'granted' }],
    [
      'a visa that expires before it was granted',
      { stage: 'granted', grantedOn: '2027-01-10', visaExpiresOn: '2027-01-09' },
    ],
    ['a refusal with no category', { stage: 'refused', decidedOn: '2027-01-10', categories: [] }],
    [
      'a refusal with an unknown category',
      { stage: 'refused', decidedOn: '2027-01-10', categories: ['SYNTHETIC-CATEGORY'] },
    ],
    [
      'a refusal with a category twice',
      { stage: 'refused', decidedOn: '2027-01-10', categories: ['english', 'english'] },
    ],
    ['outcome fields on a plain move', { stage: 'biometrics', grantedOn: '2027-01-10' }],
  ])('refuses %s', (_label, body) => {
    expect(ChangeVisaStageBodySchema.safeParse(body).success).toBe(false);
  });

  it.each<[string, Record<string, unknown>]>([
    ['a plain move', { stage: 'oshc_arranged' }],
    ['lodged without a lodgement, for a return from further information', { stage: 'lodged' }],
    [
      'a refusal',
      { stage: 'refused', decidedOn: '2027-01-10', categories: ['financial_capacity', 'other'] },
    ],
  ])('accepts %s', (_label, body) => {
    expect(ChangeVisaStageBodySchema.safeParse(body).success).toBe(true);
  });
});

describe('UpdateVisaCaseBodySchema', () => {
  it('refuses an OSHC policy that ends before it starts', () => {
    const body = {
      oshc: { providerName: 'Synthetic Cover', startsOn: '2027-02-01', endsOn: '2027-01-31' },
    };
    expect(UpdateVisaCaseBodySchema.safeParse(body).success).toBe(false);
  });

  it('refuses an empty change', () => {
    expect(UpdateVisaCaseBodySchema.safeParse({}).success).toBe(false);
  });
});
