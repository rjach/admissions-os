import { describe, expect, it } from 'vitest';
import {
  APPLICATION_STAGE_MACHINE,
  APPLICATION_STAGES,
  isProviderGatedMove,
  type ApplicationStage,
} from './applications';
import { LEAD_STAGE_MACHINE, LEAD_STAGES, type LeadStage } from './leads';
import { ROLES, type Role } from './permissions';
import { canMoveStage, nextStages, type StageMachine } from './stage-machine';
import { STUDENT_STAGE_MACHINE, STUDENT_STAGES, type StudentStage } from './students';

function allowedMoves<TStage extends string>(machine: StageMachine<TStage>) {
  return (Object.keys(machine) as TStage[]).flatMap((from) =>
    machine[from].flatMap((transition) =>
      transition.roles.map((role): [TStage, TStage, Role] => [from, transition.to, role]),
    ),
  );
}

describe('student stage machine', () => {
  it('has a row for every stage, and moves only to known stages', () => {
    expect(Object.keys(STUDENT_STAGE_MACHINE).sort()).toEqual([...STUDENT_STAGES].sort());
    for (const [, to] of allowedMoves(STUDENT_STAGE_MACHINE)) {
      expect(STUDENT_STAGES).toContain(to);
    }
  });

  it.each(allowedMoves(STUDENT_STAGE_MACHINE))('allows %s -> %s for %s', (from, to, role) => {
    expect(canMoveStage(STUDENT_STAGE_MACHINE, from, to, role)).toBe(true);
  });

  it.each<[StudentStage, StudentStage, Role]>([
    ['onboarding', 'applications', 'owner'],
    ['onboarding', 'documents', 'documentation_officer'],
    ['withdrawn', 'onboarding', 'counsellor'],
    ['abroad', 'completed', 'counsellor'],
    ['completed', 'onboarding', 'owner'],
    ['documents', 'applications', 'finance'],
    ['visa', 'pre_departure', 'front_desk'],
  ])('refuses %s -> %s for %s', (from, to, role) => {
    expect(canMoveStage(STUDENT_STAGE_MACHINE, from, to, role)).toBe(false);
  });

  it('gives finance and front desk no moves at all', () => {
    for (const stage of STUDENT_STAGES) {
      expect(nextStages(STUDENT_STAGE_MACHINE, stage, 'finance')).toEqual([]);
      expect(nextStages(STUDENT_STAGE_MACHINE, stage, 'front_desk')).toEqual([]);
    }
  });

  it('lets every staff role withdraw an active student except the documentation officer', () => {
    expect(nextStages(STUDENT_STAGE_MACHINE, 'documents', 'counsellor')).toContain('withdrawn');
    expect(nextStages(STUDENT_STAGE_MACHINE, 'documents', 'documentation_officer')).not.toContain(
      'withdrawn',
    );
  });
});

describe('lead stage machine', () => {
  it('has a row for every stage', () => {
    expect(Object.keys(LEAD_STAGE_MACHINE).sort()).toEqual([...LEAD_STAGES].sort());
  });

  it.each(allowedMoves(LEAD_STAGE_MACHINE))('allows %s -> %s for %s', (from, to, role) => {
    expect(canMoveStage(LEAD_STAGE_MACHINE, from, to, role)).toBe(true);
  });

  it('never reaches converted by a stage change', () => {
    for (const stage of LEAD_STAGES) {
      for (const role of ROLES) {
        expect(nextStages(LEAD_STAGE_MACHINE, stage, role)).not.toContain('converted');
      }
    }
  });

  it.each<[LeadStage, LeadStage, Role]>([
    ['converted', 'contacted', 'owner'],
    ['contacted', 'new', 'owner'],
    ['new', 'contacted', 'documentation_officer'],
    ['new', 'lost', 'finance'],
  ])('refuses %s -> %s for %s', (from, to, role) => {
    expect(canMoveStage(LEAD_STAGE_MACHINE, from, to, role)).toBe(false);
  });
});

describe('application stage machine', () => {
  it('has a row for every stage, and moves only to known stages', () => {
    expect(Object.keys(APPLICATION_STAGE_MACHINE).sort()).toEqual([...APPLICATION_STAGES].sort());
    for (const [, to] of allowedMoves(APPLICATION_STAGE_MACHINE)) {
      expect(APPLICATION_STAGES).toContain(to);
    }
  });

  it.each(allowedMoves(APPLICATION_STAGE_MACHINE))('allows %s -> %s for %s', (from, to, role) => {
    expect(canMoveStage(APPLICATION_STAGE_MACHINE, from, to, role)).toBe(true);
  });

  it.each<[ApplicationStage, ApplicationStage, Role]>([
    ['preparing', 'coe_issued', 'owner'],
    ['preparing', 'submitted', 'documentation_officer'],
    ['rejected_by_provider', 'preparing', 'owner'],
    ['offer_lapsed', 'conditional_offer', 'owner'],
    ['withdrawn', 'preparing', 'counsellor'],
    ['submitted', 'conditional_offer', 'finance'],
    ['unconditional_offer', 'accepted_deposit_paid', 'documentation_officer'],
  ])('refuses %s -> %s for %s', (from, to, role) => {
    expect(canMoveStage(APPLICATION_STAGE_MACHINE, from, to, role)).toBe(false);
  });

  it('gives finance and front desk no moves at all', () => {
    for (const stage of APPLICATION_STAGES) {
      expect(nextStages(APPLICATION_STAGE_MACHINE, stage, 'finance')).toEqual([]);
      expect(nextStages(APPLICATION_STAGE_MACHINE, stage, 'front_desk')).toEqual([]);
    }
  });

  it('checks the provider gate when the application is submitted, and on no other move', () => {
    const gated = allowedMoves(APPLICATION_STAGE_MACHINE).filter(([from, to]) =>
      isProviderGatedMove(from, to),
    );
    expect(new Set(gated.map(([from, to]) => `${from}->${to}`))).toEqual(
      new Set(['preparing->submitted']),
    );
  });
});
