import { describe, expect, it } from 'vitest';
import { auditActionLabel, supportRouteOf } from './compliance-labels';

describe('supportRouteOf', () => {
  it.each([
    ['GET /students', { route: 'GET /students', recordIds: [] }],
    [
      'GET /students/:studentId studentId=00000000000000000000a001',
      { route: 'GET /students/:studentId', recordIds: ['00000000000000000000a001'] },
    ],
    [
      'POST /students/:studentId/reveal studentId=not_an_id',
      { route: 'POST /students/:studentId/reveal', recordIds: ['not an ID'] },
    ],
  ])('splits %s into the route and its record IDs', (resourceId, expected) => {
    expect(supportRouteOf(resourceId)).toEqual(expected);
  });

  it('has no route for a value that is not a route', () => {
    expect(supportRouteOf('00000000000000000000a001')).toBeNull();
  });
});

describe('auditActionLabel', () => {
  it('names two-factor setup in words', () => {
    expect(auditActionLabel('auth.two_factor_enrol')).toBe('Set up two-factor');
  });
});
