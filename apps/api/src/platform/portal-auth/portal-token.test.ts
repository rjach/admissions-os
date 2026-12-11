import { describe, expect, it } from 'vitest';
import { createToken } from '../auth/tokens';
import { formatPortalToken, parsePortalToken } from './portal-token';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const RECORD = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const SECRET = 's'.repeat(43);

describe('portal tokens', () => {
  it('round-trips the organisation, record and secret', () => {
    const secret = createToken();
    const token = formatPortalToken({ orgId: ORG, recordId: RECORD, secret });
    expect(parsePortalToken(token)).toEqual({ orgId: ORG, recordId: RECORD, secret });
  });

  it.each([
    ['too few parts', `${ORG}.${RECORD}`],
    ['too many parts', `${ORG}.${RECORD}.${SECRET}.extra`],
    ['an organisation that is not an id', `not-an-id.${RECORD}.${SECRET}`],
    ['an upper-case organisation id', `${ORG.toUpperCase()}.${RECORD}.${SECRET}`],
    ['a record that is not an id', `${ORG}.not-an-id.${SECRET}`],
    ['a short secret', `${ORG}.${RECORD}.short`],
    ['an overlong secret', `${ORG}.${RECORD}.${'s'.repeat(65)}`],
    ['a secret with other characters', `${ORG}.${RECORD}.${'s'.repeat(42)}=`],
    ['an empty value', ''],
    ['no value', undefined],
  ])('refuses %s', (_case, value) => {
    expect(parsePortalToken(value)).toBeNull();
  });
});
