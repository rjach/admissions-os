import { describe, expect, it } from 'vitest';
import { SourceSchema } from './schemas';

const source = (url: string) => ({
  id: 'S1',
  title_en: 'Synthetic source',
  type: 'secondary',
  urls: [url],
  retrieved_on: '2026-12-07',
});

describe('pack source URLs', () => {
  it('accepts an https address', () => {
    expect(SourceSchema.safeParse(source('https://synthetic.invalid/page')).success).toBe(true);
  });

  it.each([
    'http://synthetic.invalid/',
    'javascript:alert(1)',
    'data:text/html,synthetic',
    'file:///synthetic',
    'https://name:word@synthetic.invalid/',
    'not a url',
  ])('refuses %s', (url) => {
    expect(SourceSchema.safeParse(source(url)).success).toBe(false);
  });
});
