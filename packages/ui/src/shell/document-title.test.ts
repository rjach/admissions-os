import { describe, expect, it } from 'vitest';
import { documentTitle } from './document-title';

describe('documentTitle', () => {
  it('joins the screen, its parents and the app name, most specific first', () => {
    expect(documentTitle('Documents', 'Student', 'Admissions OS')).toEqual({
      meta: [{ title: 'Documents · Student · Admissions OS' }],
    });
  });
});
