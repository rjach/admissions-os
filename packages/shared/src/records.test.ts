import { describe, expect, it } from 'vitest';
import { CreateLeadBodySchema } from './leads';
import { IntakeSchema, PhoneSchema } from './records';
import {
  PassportNumberSchema,
  StudentListQuerySchema,
  StudentSearchBodySchema,
  UpdateStudentProfileBodySchema,
} from './students';
import { CreateTaskBodySchema } from './tasks';

describe('record schemas', () => {
  it.each(['2027-02', '2026-12'])('accepts the intake %s', (value) => {
    expect(IntakeSchema.safeParse(value).success).toBe(true);
  });

  it.each(['2027-13', '2027-2', 'Feb 2027'])('refuses the intake %s', (value) => {
    expect(IntakeSchema.safeParse(value).success).toBe(false);
  });

  it.each(['+977 980-000-0000', '(01) 400 0000'])('accepts the phone %s', (value) => {
    expect(PhoneSchema.safeParse(value).success).toBe(true);
  });

  it.each(['12345', 'call me', '9800000000x'])('refuses the phone %s', (value) => {
    expect(PhoneSchema.safeParse(value).success).toBe(false);
  });

  it('upper-cases a passport number', () => {
    expect(PassportNumberSchema.parse(' synthetic-passport-000 ')).toBe('SYNTHETIC-PASSPORT-000');
  });

  it('keeps search text out of the list query string', () => {
    expect(StudentListQuerySchema.safeParse({ text: 'Synthetic' }).success).toBe(false);
  });

  it('requires search text in a search', () => {
    expect(StudentSearchBodySchema.safeParse({}).success).toBe(false);
  });

  it('refuses an organisation in a body', () => {
    const lead = {
      fullName: 'Synthetic Student Zero',
      phone: '9800000000',
      source: 'walk_in',
      branchId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    };
    expect(CreateLeadBodySchema.safeParse(lead).success).toBe(true);
    expect(
      CreateLeadBodySchema.safeParse({ ...lead, orgId: 'bbbbbbbbbbbbbbbbbbbbbbbb' }).success,
    ).toBe(false);
  });

  it('refuses an empty profile change', () => {
    expect(UpdateStudentProfileBodySchema.safeParse({}).success).toBe(false);
  });

  it('refuses a task about both a student and a lead', () => {
    const task = {
      title: 'Synthetic',
      dueAt: '2026-12-08T04:00:00.000Z',
      studentId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      leadId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
    };
    expect(CreateTaskBodySchema.safeParse(task).success).toBe(false);
  });
});
