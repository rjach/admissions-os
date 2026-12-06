import { describe, expect, it } from 'vitest';
import { literalPattern } from './students.service';

describe('literalPattern', () => {
  it.each([
    ['.*(', String.raw`\.\*\(`],
    ['a+b?', String.raw`a\+b\?`],
    ['[x]{2}', String.raw`\[x\]\{2\}`],
    ['^a|b$', String.raw`\^a\|b\$`],
    [String.raw`a\b/c`, String.raw`a\\b\/c`],
    ['Synthetic Student', 'Synthetic Student'],
  ])('escapes %s as %s', (text, escaped) => {
    expect(literalPattern(text)).toBe(escaped);
  });

  it('matches only the literal text once escaped', () => {
    const pattern = new RegExp(literalPattern('a.c'));
    expect(pattern.test('a.c')).toBe(true);
    expect(pattern.test('abc')).toBe(false);
  });
});
