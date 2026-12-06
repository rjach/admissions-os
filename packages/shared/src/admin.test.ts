import { describe, expect, it } from 'vitest';
import {
  CreateTenantBodySchema,
  FlagKeySchema,
  InviteStaffBodySchema,
  ReasonSchema,
  SetFlagBodySchema,
} from './admin';
import { DateOnlySchema } from './records';

const validTenant = {
  organisationName: 'Synthetic Consultancy',
  countryCode: 'NP',
  branchName: 'Main branch',
  billingRail: 'npr',
  planCode: 'np-office-monthly',
  status: 'pilot',
  pilotEndsOn: '2027-01-31',
  ownerName: 'Synthetic Owner',
  ownerEmail: 'owner@synthetic.invalid',
  reason: 'Signed pilot agreement',
};

describe('admin contracts', () => {
  it.each(['', '   ', 'abc'])('refuses the reason %j as too short', (reason) => {
    expect(ReasonSchema.safeParse(reason).success).toBe(false);
  });

  it('trims a reason', () => {
    expect(ReasonSchema.parse('  Pilot signed  ')).toBe('Pilot signed');
  });

  it.each(['2027-02-30', '2027-13-01', '27-01-01', '2027-1-1'])('refuses the date %s', (value) => {
    expect(DateOnlySchema.safeParse(value).success).toBe(false);
  });

  it('accepts a real date', () => {
    expect(DateOnlySchema.parse('2028-02-29')).toBe('2028-02-29');
  });

  it.each(['ai.document_extraction', 'billing', 'ai.gs-coach'])(
    'accepts the flag key %s',
    (key) => {
      expect(FlagKeySchema.safeParse(key).success).toBe(true);
    },
  );

  it.each(['AI.x', '.ai', 'ai..x', 'ai x', ''])('refuses the flag key %j', (key) => {
    expect(FlagKeySchema.safeParse(key).success).toBe(false);
  });

  it('accepts a whole create-tenant body', () => {
    expect(CreateTenantBodySchema.safeParse(validTenant).success).toBe(true);
  });

  it('refuses a create-tenant body without a reason', () => {
    expect(CreateTenantBodySchema.safeParse({ ...validTenant, reason: undefined }).success).toBe(
      false,
    );
  });

  it('refuses an organisation ID in places where none is expected', () => {
    expect(
      CreateTenantBodySchema.safeParse({ ...validTenant, orgId: 'a'.repeat(24) }).success,
    ).toBe(false);
  });

  it('refuses the same role twice in an invite', () => {
    const invite = {
      email: 'staff@synthetic.invalid',
      name: 'Synthetic Staff',
      roles: ['support', 'support'],
      reason: 'New support hire',
    };
    expect(InviteStaffBodySchema.safeParse(invite).success).toBe(false);
  });

  it('refuses a flag change without a reason', () => {
    expect(SetFlagBodySchema.safeParse({ key: 'ai.x', enabled: false }).success).toBe(false);
  });
});
