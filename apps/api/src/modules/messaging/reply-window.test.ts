import { describe, expect, it } from 'vitest';
import { decodeTimeCursor, encodeTimeCursor } from './inbox-cursor';
import { REPLY_WINDOW_MS, replyWindow, templatesAllowed } from './reply-window';

const LAST_INBOUND = new Date('2026-12-08T09:00:00.000Z');
const at = (offsetMs: number) => new Date(LAST_INBOUND.getTime() + offsetMs);

describe('replyWindow', () => {
  it.each([
    ['just after the message', 1, true],
    ['one millisecond before 24 hours', REPLY_WINDOW_MS - 1, true],
    ['at exactly 24 hours', REPLY_WINDOW_MS, false],
    ['after 24 hours', REPLY_WINDOW_MS + 1, false],
  ])('is %s: open %s', (_label, offset, open) => {
    expect(replyWindow(LAST_INBOUND, at(offset)).open).toBe(open);
  });

  it('closes 24 hours after the contact’s last message', () => {
    expect(replyWindow(LAST_INBOUND, at(1)).closesAt?.toISOString()).toBe(
      '2026-12-09T09:00:00.000Z',
    );
  });

  it('is closed, with no closing time, when the contact never wrote', () => {
    expect(replyWindow(null, LAST_INBOUND)).toEqual({ open: false, closesAt: null });
  });
});

describe('templatesAllowed', () => {
  it.each([
    ['window open, no opt-in', true, null, true],
    ['window closed, opt-in recorded', false, LAST_INBOUND, true],
    ['window closed, no opt-in', false, null, false],
  ])('%s: %s', (_label, open, optInAt, expected) => {
    expect(templatesAllowed({ open, closesAt: null }, optInAt)).toBe(expected);
  });
});

describe('time cursors', () => {
  it('round-trips a time and an ID', () => {
    const cursor = encodeTimeCursor(LAST_INBOUND, 'aaaaaaaaaaaaaaaaaaaaaaaa');
    expect(decodeTimeCursor(cursor)).toEqual({ at: LAST_INBOUND, id: 'aaaaaaaaaaaaaaaaaaaaaaaa' });
  });

  it('reads no cursor as the first page', () => {
    expect(decodeTimeCursor(undefined)).toBeUndefined();
  });

  it.each(['aaaaaaaaaaaaaaaaaaaaaaaa', '123_not-an-id', '-1_aaaaaaaaaaaaaaaaaaaaaaaa'])(
    'refuses %s as invalid input',
    (cursor) => {
      expect(() => decodeTimeCursor(cursor)).toThrow(
        expect.objectContaining({ code: 'invalid_input' }),
      );
    },
  );
});
