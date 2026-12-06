import { describe, expect, it } from 'vitest';
import { describeDue, endOfLocalDay, formatIntake, localDayOf, upcomingMonths } from './format';

const NOON = new Date(2026, 11, 6, 12, 0);

describe('describeDue', () => {
  it.each([
    ['yesterday', new Date(2026, 11, 5, 18, 0), 'Overdue'],
    ['earlier today', new Date(2026, 11, 6, 9, 0), 'Today'],
    ['later today', new Date(2026, 11, 6, 23, 59), 'Today'],
    ['tomorrow', new Date(2026, 11, 7, 9, 0), 'Tomorrow'],
  ])('calls a task due %s "%s"', (_, due, label) => {
    expect(describeDue(due.toISOString(), NOON).label).toBe(label);
  });

  it('gives the date for anything further away', () => {
    expect(describeDue(new Date(2026, 11, 20, 9, 0).toISOString(), NOON)).toEqual({
      label: '20 Dec 2026',
      tone: 'later',
    });
  });
});

describe('formatIntake', () => {
  it('names the month and year', () => {
    expect(formatIntake('2027-02')).toBe('February 2027');
  });

  it('leaves anything that is not a month as it is', () => {
    expect(formatIntake('soon')).toBe('soon');
  });
});

describe('upcomingMonths', () => {
  it('starts this month and crosses the year end', () => {
    expect(upcomingMonths(3, NOON).map((month) => month.value)).toEqual([
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
  });
});

describe('endOfLocalDay', () => {
  it('is on the same local day it was picked for', () => {
    expect(localDayOf(endOfLocalDay('2026-12-24'))).toBe('2026-12-24');
  });
});
