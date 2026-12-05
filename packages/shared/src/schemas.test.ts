import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import { ApiErrorBodySchema } from './errors';
import { ObjectIdSchema } from './ids';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PageQuerySchema, pageOf } from './pagination';

describe('ObjectIdSchema', () => {
  it('accepts a 24-character hex id', () => {
    expect(ObjectIdSchema.safeParse('aaaaaaaaaaaaaaaaaaaaaaaa').success).toBe(true);
  });

  it.each(['', 'abc', 'AAAAAAAAAAAAAAAAAAAAAAAA', 'zzzzzzzzzzzzzzzzzzzzzzzz'])(
    'rejects %s',
    (value) => {
      expect(ObjectIdSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('PageQuerySchema', () => {
  it('applies the default page size', () => {
    expect(PageQuerySchema.parse({})).toEqual({ limit: DEFAULT_PAGE_SIZE });
  });

  it('reads the limit from a query string value', () => {
    expect(PageQuerySchema.parse({ limit: '10', cursor: 'abc' })).toEqual({
      limit: 10,
      cursor: 'abc',
    });
  });

  it.each(['0', '-1', '1.5', String(MAX_PAGE_SIZE + 1), 'many'])(
    'rejects a limit of %s',
    (limit) => {
      expect(PageQuerySchema.safeParse({ limit }).success).toBe(false);
    },
  );

  it('rejects an unknown key', () => {
    expect(PageQuerySchema.safeParse({ offset: '5' }).success).toBe(false);
  });
});

describe('pageOf', () => {
  it('describes a page of rows', () => {
    const schema = pageOf(z.object({ id: z.string() }));
    expect(schema.parse({ items: [{ id: '1' }], nextCursor: null })).toEqual({
      items: [{ id: '1' }],
      nextCursor: null,
    });
  });
});

describe('ApiErrorBodySchema', () => {
  it('rejects an unknown error code', () => {
    const body = { error: { code: 'teapot', message: 'x', requestId: 'r' } };
    expect(ApiErrorBodySchema.safeParse(body).success).toBe(false);
  });
});
