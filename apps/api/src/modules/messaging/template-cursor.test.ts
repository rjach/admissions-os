import { describe, expect, it } from 'vitest';
import { AppError } from '../../platform/errors';
import { decodeTemplateCursor, encodeTemplateCursor } from './template-cursor';

const ID = '999999999999999999999999';

describe('template cursors', () => {
  it.each(['synthetic_follow_up', 'a', 'synthetic.with.dots', 'नमस्ते_synthetic'])(
    'reads back the name %s and the ID it was made from',
    (name) => {
      expect(decodeTemplateCursor(encodeTemplateCursor({ name, id: ID }))).toEqual({
        name,
        id: ID,
      });
    },
  );

  it('reads no cursor as the first page', () => {
    expect(decodeTemplateCursor(undefined)).toBeUndefined();
  });

  it.each([
    ['no separator', 'c3ludGhldGlj'],
    ['an ID that is not an object ID', 'c3ludGhldGlj.not-an-id'],
    ['an empty name', `.${ID}`],
    ['a third part', `c3ludGhldGlj.${ID}.extra`],
    ['a name that is not canonical base64url', `c3ludGhldGlj=.${ID}`],
  ])('refuses a cursor with %s', (_what, cursor) => {
    expect(() => decodeTemplateCursor(cursor)).toThrow(AppError);
  });
});
