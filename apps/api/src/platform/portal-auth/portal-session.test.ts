import type { FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { hashToken } from '../auth/tokens';
import { currentContext } from '../context';
import type { Database } from '../db/database';
import {
  createPortalSessionResolver,
  PORTAL_ABSOLUTE_LIFETIME_MS,
  PORTAL_COOKIE_NAME,
  PORTAL_IDLE_TIMEOUT_MS,
  portalCookieName,
  portalSessionIsUsable,
  SECURE_PORTAL_COOKIE_NAME,
  usesSecurePortalCookies,
  type StoredPortalSession,
} from './portal-session';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const SESSION = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const ACCOUNT = 'cccccccccccccccccccccccc';
const STUDENT = 'dddddddddddddddddddddddd';
const SECRET = 's'.repeat(43);
const NOW = new Date('2026-12-08T10:00:00.000Z');
const MINUTE_MS = 60_000;

function stored(overrides: Partial<StoredPortalSession> = {}): StoredPortalSession {
  return {
    id: SESSION,
    portalAccountId: ACCOUNT,
    studentId: STUDENT,
    secretHash: hashToken(SECRET),
    lastSeenAt: new Date(NOW.getTime() - 2 * MINUTE_MS),
    expiresAt: new Date(NOW.getTime() + PORTAL_ABSOLUTE_LIFETIME_MS),
    revokedAt: null,
    ...overrides,
  };
}

describe('portalSessionIsUsable', () => {
  it('accepts a live session', () => {
    expect(portalSessionIsUsable(stored(), NOW)).toBe(true);
  });

  it('refuses a revoked session', () => {
    expect(portalSessionIsUsable(stored({ revokedAt: NOW }), NOW)).toBe(false);
  });

  it('refuses a session at its absolute expiry', () => {
    expect(portalSessionIsUsable(stored({ expiresAt: NOW }), NOW)).toBe(false);
  });

  it('accepts a session idle just under 30 minutes', () => {
    const lastSeenAt = new Date(NOW.getTime() - PORTAL_IDLE_TIMEOUT_MS + 1);
    expect(portalSessionIsUsable(stored({ lastSeenAt }), NOW)).toBe(true);
  });

  it('refuses a session idle for 30 minutes', () => {
    const lastSeenAt = new Date(NOW.getTime() - PORTAL_IDLE_TIMEOUT_MS);
    expect(portalSessionIsUsable(stored({ lastSeenAt }), NOW)).toBe(false);
  });

  it('lasts seven days at most', () => {
    expect(PORTAL_ABSOLUTE_LIFETIME_MS).toBe(7 * 24 * 60 * MINUTE_MS);
  });
});

describe('the portal cookie', () => {
  it('is named __Host-aos_portal when Secure, and aos_portal over plain http', () => {
    expect(portalCookieName(true)).toBe(SECURE_PORTAL_COOKIE_NAME);
    expect(SECURE_PORTAL_COOKIE_NAME).toBe('__Host-aos_portal');
    expect(portalCookieName(false)).toBe(PORTAL_COOKIE_NAME);
  });

  it.each([
    [{ NODE_ENV: 'production', PORTAL_ORIGIN: 'http://localhost:8083' }, true],
    [{ NODE_ENV: 'development', PORTAL_ORIGIN: 'https://portal.synthetic.invalid' }, true],
    [{ NODE_ENV: 'development', PORTAL_ORIGIN: 'http://localhost:8083' }, false],
    [{ NODE_ENV: 'development' }, false],
  ])('is Secure for %o: %s', (env, secure) => {
    expect(usesSecurePortalCookies({ ...env, WEB_ORIGIN: 'http://localhost:5173' })).toBe(secure);
  });
});

function fakeTenant(session: StoredPortalSession | null, account: unknown) {
  const portalSession = {
    findUnique: vi.fn().mockResolvedValue(session),
    update: vi.fn().mockResolvedValue({ id: SESSION }),
  };
  const portalAccount = { findUnique: vi.fn().mockResolvedValue(account) };
  const db = { tenant: { portalSession, portalAccount } } as unknown as Database;
  return { db, portalSession, portalAccount };
}

function requestWith(cookie: string | undefined): FastifyRequest {
  return {
    id: 'request-1',
    cookies: cookie === undefined ? {} : { [PORTAL_COOKIE_NAME]: cookie },
  } as unknown as FastifyRequest;
}

const COOKIE = `${ORG}.${SESSION}.${SECRET}`;
const ACTIVE = { status: 'active', studentId: STUDENT };

describe('createPortalSessionResolver', () => {
  it('resolves a live session of an active account to the student', async () => {
    const { db } = fakeTenant(stored(), ACTIVE);
    const resolve = createPortalSessionResolver(db, () => NOW, false);
    expect(await resolve(requestWith(COOKIE))).toEqual({
      kind: 'student',
      portalAccountId: ACCOUNT,
      studentId: STUDENT,
      orgId: ORG,
    });
  });

  it('looks the session up inside the organisation the cookie names', async () => {
    const { db, portalSession } = fakeTenant(stored(), ACTIVE);
    let scopedTo: string | undefined;
    portalSession.findUnique.mockImplementation(() => {
      scopedTo = currentContext()?.student?.orgId;
      return Promise.resolve(stored());
    });
    await createPortalSessionResolver(db, () => NOW, false)(requestWith(COOKIE));
    expect(scopedTo).toBe(ORG);
  });

  it.each([
    ['no cookie', undefined],
    ['a malformed cookie', 'not-a-token'],
    ['a staff-shaped token', 'x'.repeat(43)],
  ])('answers nobody for %s, without a query', async (_case, cookie) => {
    const { db, portalSession } = fakeTenant(stored(), ACTIVE);
    expect(await createPortalSessionResolver(db, () => NOW, false)(requestWith(cookie))).toBeNull();
    expect(portalSession.findUnique).not.toHaveBeenCalled();
  });

  it('answers nobody for a wrong secret', async () => {
    const { db } = fakeTenant(stored(), ACTIVE);
    const wrong = `${ORG}.${SESSION}.${'t'.repeat(43)}`;
    expect(await createPortalSessionResolver(db, () => NOW, false)(requestWith(wrong))).toBeNull();
  });

  it('answers nobody for an idle session', async () => {
    const idle = stored({ lastSeenAt: new Date(NOW.getTime() - PORTAL_IDLE_TIMEOUT_MS) });
    const { db } = fakeTenant(idle, ACTIVE);
    expect(await createPortalSessionResolver(db, () => NOW, false)(requestWith(COOKIE))).toBeNull();
  });

  it.each([
    ['disabled', { status: 'disabled', studentId: STUDENT }],
    ['still invited', { status: 'invited', studentId: STUDENT }],
    ['for another student', { status: 'active', studentId: 'eeeeeeeeeeeeeeeeeeeeeeee' }],
    ['gone', null],
  ])('answers nobody when the account is %s', async (_case, account) => {
    const { db } = fakeTenant(stored(), account);
    expect(await createPortalSessionResolver(db, () => NOW, false)(requestWith(COOKIE))).toBeNull();
  });

  it('reads only the plain-named cookie over http and only the __Host- one when Secure', async () => {
    const { db } = fakeTenant(stored(), ACTIVE);
    const request = {
      id: 'request-1',
      cookies: { [PORTAL_COOKIE_NAME]: COOKIE },
    } as unknown as FastifyRequest;
    expect(await createPortalSessionResolver(db, () => NOW, true)(request)).toBeNull();
  });

  it('records activity when the last was over a minute ago', async () => {
    const { db, portalSession } = fakeTenant(stored(), ACTIVE);
    await createPortalSessionResolver(db, () => NOW, false)(requestWith(COOKIE));
    expect(portalSession.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { lastSeenAt: NOW } }),
    );
  });

  it('does not write on every request', async () => {
    const recent = stored({ lastSeenAt: new Date(NOW.getTime() - MINUTE_MS / 2) });
    const { db, portalSession } = fakeTenant(recent, ACTIVE);
    await createPortalSessionResolver(db, () => NOW, false)(requestWith(COOKIE));
    expect(portalSession.update).not.toHaveBeenCalled();
  });
});
