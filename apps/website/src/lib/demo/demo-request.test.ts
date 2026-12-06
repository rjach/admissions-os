import { describe, expect, it } from 'vitest';
import { demoRequestEmail, parseDemoRequest } from './demo-request';

const validFields = {
  name: 'Synthetic Person',
  email: 'nobody@synthetic.invalid',
  organisation: 'Synthetic Consultancy',
  role: 'owner',
  offices: '2-5',
  meeting: 'kathmandu',
};

describe('parseDemoRequest', () => {
  it('accepts a complete request', () => {
    const result = parseDemoRequest(validFields);
    expect(result).toEqual({ kind: 'valid', request: validFields });
  });

  it('treats empty optional fields as not given', () => {
    const result = parseDemoRequest({ ...validFields, phone: '  ', message: '' });
    expect(result).toEqual({ kind: 'valid', request: validFields });
  });

  it('reports a filled honeypot without validating anything else', () => {
    expect(parseDemoRequest({ website: 'https://spam.invalid' })).toEqual({ kind: 'honeypot' });
  });

  it('names each missing required field', () => {
    const result = parseDemoRequest({});
    expect(result.kind).toBe('invalid');
    if (result.kind !== 'invalid') return;
    expect(Object.keys(result.fieldErrors).sort()).toEqual(
      ['email', 'meeting', 'name', 'offices', 'organisation', 'role'].sort(),
    );
  });

  it('says what to enter for each missing text field, in plain words', () => {
    const result = parseDemoRequest({});
    expect(result.kind === 'invalid' && result.fieldErrors).toMatchObject({
      name: 'Enter your name.',
      email: 'Enter an email address we can reply to.',
      organisation: 'Enter the name of your consultancy or company.',
    });
  });

  it('refuses an email address that cannot be replied to, without echoing it', () => {
    const result = parseDemoRequest({ ...validFields, email: 'not-an-address' });
    expect(result).toEqual({
      kind: 'invalid',
      fieldErrors: { email: 'Enter an email address we can reply to.' },
    });
  });

  it('refuses a choice outside the list', () => {
    const result = parseDemoRequest({ ...validFields, role: 'admin' });
    expect(result).toEqual({ kind: 'invalid', fieldErrors: { role: 'Choose your role.' } });
  });

  it('refuses a field the form does not have', () => {
    const result = parseDemoRequest({ ...validFields, orgId: 'x' });
    expect(result.kind).toBe('invalid');
  });

  it('refuses a message over 2,000 characters', () => {
    const result = parseDemoRequest({ ...validFields, message: 'a'.repeat(2001) });
    expect(result).toEqual({
      kind: 'invalid',
      fieldErrors: { message: 'Keep the message under 2,000 characters.' },
    });
  });

  it('flattens line breaks in single-line fields so the email layout cannot be changed', () => {
    const result = parseDemoRequest({ ...validFields, name: 'Synthetic\r\nPerson' });
    expect(result.kind === 'valid' && result.request.name).toBe('Synthetic Person');
  });
});

describe('demoRequestEmail', () => {
  it('writes every field as plain text with readable labels', () => {
    const email = demoRequestEmail({
      ...validFields,
      role: 'owner',
      offices: '2-5',
      meeting: 'kathmandu',
    });
    expect(email.subject).toBe('Demo request from the website');
    expect(email.text).toContain('Organisation: Synthetic Consultancy');
    expect(email.text).toContain('Role: Owner or director');
    expect(email.text).toContain('Meeting: At our office in Kathmandu');
    expect(email.text).toContain('Phone: not given');
  });
});
