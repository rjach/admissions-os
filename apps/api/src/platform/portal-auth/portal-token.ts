import { ObjectIdSchema } from '@aos/shared';

/**
 * A portal token is `<orgId>.<recordId>.<secret>`: the portal invite link
 * names a portal account, the portal cookie names a portal session. The two
 * IDs say where to look, inside one organisation's tenant scope; only the
 * secret proves anything, and only its SHA-256 is stored. Same shape as the
 * staff invite token (platform/auth/invite-token.ts), so no global model is
 * needed to find the organisation.
 */

const SEPARATOR = '.';
const PARTS = 3;
const MIN_SECRET_LENGTH = 32;
const MAX_SECRET_LENGTH = 64;
const SECRET_PATTERN = /^[A-Za-z0-9_-]+$/;

export interface PortalToken {
  orgId: string;
  recordId: string;
  secret: string;
}

/** @returns The value for the invite link or the cookie */
export function formatPortalToken(token: PortalToken): string {
  return [token.orgId, token.recordId, token.secret].join(SEPARATOR);
}

/**
 * Reads a portal token from untrusted input: a request body or a cookie.
 *
 * @returns The parts, or null when the shape is wrong
 */
export function parsePortalToken(value: string | undefined): PortalToken | null {
  if (!value) return null;
  const parts = value.split(SEPARATOR);
  if (parts.length !== PARTS) return null;
  const [orgId = '', recordId = '', secret = ''] = parts;
  if (!ObjectIdSchema.safeParse(orgId).success) return null;
  if (!ObjectIdSchema.safeParse(recordId).success) return null;
  if (secret.length < MIN_SECRET_LENGTH || secret.length > MAX_SECRET_LENGTH) return null;
  if (!SECRET_PATTERN.test(secret)) return null;
  return { orgId, recordId, secret };
}
