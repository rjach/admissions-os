import { ObjectIdSchema } from '@aos/shared';

/**
 * An invite token is `<orgId>.<membershipId>.<secret>`. The two IDs say where
 * to look; only the secret proves anything, and only its hash is stored.
 * The IDs are not secret: they are opaque, and say nothing about the person.
 */

const SEPARATOR = '.';
const PARTS = 3;
const MIN_SECRET_LENGTH = 32;

/**
 * Wrong secrets allowed on one invite. Sending the invite again issues a new
 * secret with a fresh count; how often that can happen is limited in the
 * members service. The secret is 32 random bytes, so the limit stops noise,
 * not a real chance of guessing.
 */
export const MAX_INVITE_FAILURES = 5;

export interface InviteToken {
  orgId: string;
  membershipId: string;
  secret: string;
}

/** @returns The token to put in the invite link */
export function formatInviteToken(token: InviteToken): string {
  return [token.orgId, token.membershipId, token.secret].join(SEPARATOR);
}

/**
 * Reads an invite token from untrusted input.
 *
 * @returns The parts, or null when the shape is wrong
 */
export function parseInviteToken(value: string): InviteToken | null {
  const parts = value.split(SEPARATOR);
  if (parts.length !== PARTS) return null;
  const [orgId = '', membershipId = '', secret = ''] = parts;
  if (!ObjectIdSchema.safeParse(orgId).success) return null;
  if (!ObjectIdSchema.safeParse(membershipId).success) return null;
  if (secret.length < MIN_SECRET_LENGTH) return null;
  return { orgId, membershipId, secret };
}
