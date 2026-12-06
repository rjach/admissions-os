import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, label } from './format';

describe('formatMoney', () => {
  it('shows rupees with lakh grouping from paisa', () => {
    expect(formatMoney(240_000_000, 'NPR')).toContain('24,00,000');
  });

  it('shows dollars from cents', () => {
    expect(formatMoney(19_900, 'USD')).toBe('$199.00');
  });

  it('shows zero', () => {
    expect(formatMoney(0, 'USD')).toBe('$0.00');
  });
});

describe('formatDate', () => {
  it('shows the UTC calendar date', () => {
    expect(formatDate('2027-01-31T00:00:00.000Z')).toBe('31 Jan 2027');
  });
});

describe('label', () => {
  it('turns a code into words and leaves an unknown code as it is', () => {
    expect([label('next_billing_date'), label('ai.x')]).toEqual(['Next billing date', 'ai.x']);
  });
});
