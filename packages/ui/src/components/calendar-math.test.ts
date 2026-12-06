import { describe, expect, it } from 'vitest';
import { addDays, addMonths, isOutOfRange, monthGrid, parseIsoDate } from './calendar-math';

describe('calendar maths', () => {
  it.each([
    ['2026-02-29', false],
    ['2028-02-29', true],
    ['2026-13-01', false],
    ['6 Dec 2026', false],
  ])('reads %s as a real date: %s', (iso, real) => {
    expect(parseIsoDate(iso) !== null).toBe(real);
  });

  it('crosses a year end when adding days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('clamps to the end of a shorter month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  });

  it('starts every month view on a Monday and shows six weeks', () => {
    const grid = monthGrid('2026-12-06');
    expect(grid).toHaveLength(42);
    expect(grid[0]?.iso).toBe('2026-11-30');
    expect(grid.filter((day) => day.inMonth)).toHaveLength(31);
  });

  it('includes both ends of an allowed range', () => {
    expect(isOutOfRange('2026-12-06', '2026-12-06', '2026-12-06')).toBe(false);
    expect(isOutOfRange('2026-12-05', '2026-12-06')).toBe(true);
  });
});
