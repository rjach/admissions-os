import { describe, expect, it } from 'vitest';
import { formatInviteToken, parseInviteToken } from './invite-token';
import { createToken } from './tokens';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const MEMBER = 'bbbbbbbbbbbbbbbbbbbbbbbb';

describe('invite tokens', () => {
  it('round-trips the organisation, membership and secret', () => {
    const secret = createToken();
    const token = formatInviteToken({ orgId: ORG, membershipId: MEMBER, secret });
    expect(parseInviteToken(token)).toEqual({ orgId: ORG, membershipId: MEMBER, secret });
  });

  it.each([
    ['too few parts', `${ORG}.${MEMBER}`],
    ['too many parts', `${ORG}.${MEMBER}.${'s'.repeat(43)}.extra`],
    ['an organisation that is not an id', `not-an-id.${MEMBER}.${'s'.repeat(43)}`],
    ['a membership that is not an id', `${ORG}.not-an-id.${'s'.repeat(43)}`],
    ['a short secret', `${ORG}.${MEMBER}.short`],
    ['an empty value', ''],
  ])('refuses %s', (_case, value) => {
    expect(parseInviteToken(value)).toBeNull();
  });
});
