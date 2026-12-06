import { describe, expect, it } from 'vitest';
import { phoneKey } from './phone-key';

describe('phoneKey', () => {
  it.each([
    ['+977 9800000000', '9800000000'],
    ['9800000000', '9800000000'],
    ['980-000-0000', '9800000000'],
    ['(01) 400 0000', '014000000'],
    ['+61 400 000 000', '1400000000'],
  ])('makes %s into %s', (phone, key) => {
    expect(phoneKey(phone)).toBe(key);
  });
});
