import { describe, expect, it } from 'vitest';
import {
  AcceptInviteBodySchema,
  EmailSchema,
  NewPasswordSchema,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SignInBodySchema,
  TwoFactorCodeBodySchema,
} from './auth';
import { ChangeMemberRoleBodySchema, InviteMemberBodySchema } from './members';

describe('EmailSchema', () => {
  it('trims and lower-cases, so one person has one account', () => {
    expect(EmailSchema.parse('  Nobody@Synthetic.INVALID ')).toBe('nobody@synthetic.invalid');
  });

  it('refuses text that is not an email', () => {
    expect(EmailSchema.safeParse('nobody').success).toBe(false);
  });
});

describe('NewPasswordSchema', () => {
  it.each([
    [PASSWORD_MIN_LENGTH - 1, false],
    [PASSWORD_MIN_LENGTH, true],
    [PASSWORD_MAX_LENGTH, true],
    [PASSWORD_MAX_LENGTH + 1, false],
  ])('a password of %i characters is accepted: %s', (length, accepted) => {
    expect(NewPasswordSchema.safeParse('p'.repeat(length)).success).toBe(accepted);
  });
});

describe('SignInBodySchema', () => {
  it('refuses a password longer than the maximum, so nobody can make us hash megabytes', () => {
    const body = {
      email: 'nobody@synthetic.invalid',
      password: 'p'.repeat(PASSWORD_MAX_LENGTH + 1),
    };
    expect(SignInBodySchema.safeParse(body).success).toBe(false);
  });

  it('refuses an unknown field', () => {
    const body = { email: 'nobody@synthetic.invalid', password: 'p', orgId: 'x' };
    expect(SignInBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('TwoFactorCodeBodySchema', () => {
  it.each([
    ['123456', true],
    ['12345', false],
    ['1234567', false],
    ['12345a', false],
  ])('the code %s is accepted: %s', (code, accepted) => {
    expect(TwoFactorCodeBodySchema.safeParse({ code }).success).toBe(accepted);
  });
});

describe('AcceptInviteBodySchema', () => {
  it('refuses a short password', () => {
    const body = { token: 't', name: 'Synthetic Person', password: 'short' };
    expect(AcceptInviteBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('member roles', () => {
  it('refuses to invite an owner', () => {
    const body = { email: 'nobody@synthetic.invalid', name: 'N', role: 'owner', branchIds: [] };
    expect(InviteMemberBodySchema.safeParse(body).success).toBe(false);
  });

  it('refuses to make someone an owner by a role change', () => {
    expect(ChangeMemberRoleBodySchema.safeParse({ role: 'owner' }).success).toBe(false);
  });

  it('accepts a counsellor invite', () => {
    const body = {
      email: 'nobody@synthetic.invalid',
      name: 'Synthetic Person',
      role: 'counsellor',
      branchIds: ['aaaaaaaaaaaaaaaaaaaaaaaa'],
    };
    expect(InviteMemberBodySchema.safeParse(body).success).toBe(true);
  });
});
