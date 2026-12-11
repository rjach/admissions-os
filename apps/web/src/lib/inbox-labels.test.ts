import { describe, expect, it } from 'vitest';
import { CONVERSATION_ROW } from '@/test/synthetic-inbox';
import {
  blankLabel,
  packIsCurrent,
  packLine,
  replyWindowRowText,
  templateLanguageName,
} from './inbox-labels';

/** A local time on 9 December 2026, as the API would send it. */
function localIso(hours: number, minutes: number, day = 9): string {
  return new Date(2026, 11, day, hours, minutes).toISOString();
}

const NOW = new Date(2026, 11, 9, 10, 0);
const TODAY = '2026-12-09';

describe('replyWindowRowText', () => {
  it('gives only the time when replies end later today', () => {
    const row = { ...CONVERSATION_ROW, window: { open: true, closesAt: localIso(21, 40) } };
    expect(replyWindowRowText(row, NOW)).toBe('Replies until 9:40 pm');
  });

  it('gives the date as well when replies end on another day', () => {
    const row = { ...CONVERSATION_ROW, window: { open: true, closesAt: localIso(8, 5, 10) } };
    expect(replyWindowRowText(row, NOW)).toBe('Replies until 10 Dec 2026, 8:05 am');
  });

  it('says the window is closed', () => {
    const row = { ...CONVERSATION_ROW, window: { open: false, closesAt: localIso(8, 0) } };
    expect(replyWindowRowText(row, NOW)).toBe('Reply window closed');
  });
});

describe('templateLanguageName', () => {
  it.each([
    ['en', 'English'],
    ['en_US', 'English'],
    ['ne', 'Nepali'],
    ['hi', 'hi'],
  ])('names %s as %s', (code, name) => {
    expect(templateLanguageName(code)).toBe(name);
  });
});

describe('blankLabel', () => {
  it.each([
    [0, 'First blank'],
    [1, 'Second blank'],
    [9, 'Tenth blank'],
  ])('names blank %i as %s', (index, label) => {
    expect(blankLabel(index)).toBe(label);
  });
});

describe('packLine', () => {
  const pack = {
    id: 'np-au',
    version: '0.1.0',
    reviewStatus: 'released',
    nextReviewOn: null,
  } as const;

  it.each([
    [{ reviewStatus: 'draft' } as const, 'Requirements from pack np-au 0.1.0, not reviewed', false],
    [{}, 'Requirements from pack np-au 0.1.0, reviewed', true],
    [
      { nextReviewOn: '2027-03-01' },
      'Requirements from pack np-au 0.1.0, reviewed, next review due 1 Mar 2027',
      true,
    ],
    [
      { nextReviewOn: '2026-12-01' },
      'Requirements from pack np-au 0.1.0, review overdue since 1 Dec 2026',
      false,
    ],
  ])('describes %o', (overrides, line, current) => {
    const described = { ...pack, ...overrides };
    expect(packLine(described, TODAY)).toBe(line);
    expect(packIsCurrent(described, TODAY)).toBe(current);
  });
});
