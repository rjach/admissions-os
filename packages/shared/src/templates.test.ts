import { describe, expect, it } from 'vitest';
import { renderTemplate, scanPlaceholders } from './templates';

describe('scanPlaceholders', () => {
  it('lists each placeholder once, in first-use order', () => {
    expect(
      scanPlaceholders(
        'letter',
        'Dear {{student.full_name}}, {{ branch.name }} {{student.full_name}}',
      ),
    ).toEqual({ ok: true, placeholders: ['student.full_name', 'branch.name'] });
  });

  it('accepts a body with no placeholders', () => {
    expect(scanPlaceholders('message', 'Hello')).toEqual({ ok: true, placeholders: [] });
  });

  it('refuses a placeholder that does not exist', () => {
    expect(scanPlaceholders('letter', '{{student.passport_number}}')).toEqual({
      ok: false,
      unknown: ['student.passport_number'],
    });
  });

  it('refuses an agreement placeholder in a message template', () => {
    expect(scanPlaceholders('message', '{{agreement.fees}}')).toEqual({
      ok: false,
      unknown: ['agreement.fees'],
    });
  });

  it('allows agreement placeholders in an agreement template', () => {
    expect(scanPlaceholders('agreement', '{{agreement.fees}}')).toEqual({
      ok: true,
      placeholders: ['agreement.fees'],
    });
  });
});

describe('renderTemplate', () => {
  it('fills every placeholder', () => {
    expect(
      renderTemplate('{{student.full_name}} at {{branch.name}}', {
        'student.full_name': 'Synthetic Student',
        'branch.name': 'Main',
      }),
    ).toEqual({ ok: true, text: 'Synthetic Student at Main' });
  });

  it('reports each placeholder that has no value instead of leaving a hole', () => {
    expect(
      renderTemplate('{{organisation.licence_number}} {{student.email}} {{student.email}}', {
        'organisation.licence_number': null,
        'student.email': '   ',
      }),
    ).toEqual({ ok: false, missing: ['organisation.licence_number', 'student.email'] });
  });

  it('inserts a value as text, so braces in a value are not read as placeholders', () => {
    expect(
      renderTemplate('{{student.full_name}}', { 'student.full_name': '{{branch.name}}' }),
    ).toEqual({ ok: true, text: '{{branch.name}}' });
  });
});

describe('placeholder scanning on hostile text', () => {
  // CodeQL js/polynomial-redos: `{{` followed by many spaces and no closing braces.
  const hostile = '{{' + ' '.repeat(50_000) + 'x';
  const LIMIT_MS = 200;

  it('scans text with a long run of spaces after an opening brace pair in linear time', () => {
    const started = performance.now();
    scanPlaceholders('letter', hostile);
    expect(performance.now() - started).toBeLessThan(LIMIT_MS);
  });

  it('renders text with a long run of spaces after an opening brace pair in linear time', () => {
    const started = performance.now();
    renderTemplate(hostile, {});
    expect(performance.now() - started).toBeLessThan(LIMIT_MS);
  });

  it('still reads a placeholder written with spaces inside the braces', () => {
    expect(scanPlaceholders('letter', '{{  student.full_name  }}')).toEqual({
      ok: true,
      placeholders: ['student.full_name'],
    });
  });
});
