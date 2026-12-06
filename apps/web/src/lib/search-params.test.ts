import { LEAD_STAGES, ObjectIdSchema } from '@aos/shared';
import * as z from 'zod/mini';
import { describe, expect, it } from 'vitest';
import { pickValidSearch } from './search-params';

const FIELDS = { stage: z.enum(LEAD_STAGES), branchId: ObjectIdSchema };

describe('pickValidSearch', () => {
  it('keeps valid values', () => {
    expect(pickValidSearch(FIELDS, { stage: 'new', branchId: '0123456789abcdef01234567' })).toEqual(
      { stage: 'new', branchId: '0123456789abcdef01234567' },
    );
  });

  it('drops a value that does not match its schema and keeps the rest', () => {
    expect(
      pickValidSearch(FIELDS, { stage: 'nonsense', branchId: '0123456789abcdef01234567' }),
    ).toEqual({ branchId: '0123456789abcdef01234567' });
  });

  it('ignores parameters it does not know', () => {
    expect(pickValidSearch(FIELDS, { text: 'synthetic name' })).toEqual({});
  });
});
