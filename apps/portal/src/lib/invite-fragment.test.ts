import { describe, expect, it } from 'vitest';
import { inviteTokenFromFragment, isOrganisationId, organisationOfInvite } from './invite-fragment';

const ORG_ID = 'a0000000000000000000000a';
const TOKEN = `${ORG_ID}.b0000000000000000000000b.synthetic-secret`;

describe('inviteTokenFromFragment', () => {
  it.each([`#token=${TOKEN}`, `token=${TOKEN}`])('reads the token from "%s"', (hash) => {
    expect(inviteTokenFromFragment(hash)).toBe(TOKEN);
  });

  it.each(['', '#', '#token=', '#other=1'])('finds no token in "%s"', (hash) => {
    expect(inviteTokenFromFragment(hash)).toBeNull();
  });
});

describe('organisationOfInvite', () => {
  it('reads the organisation from the first part of the token', () => {
    expect(organisationOfInvite(TOKEN)).toBe(ORG_ID);
  });

  it('gives nothing for a token of another shape', () => {
    expect(organisationOfInvite('synthetic-token')).toBeNull();
  });
});

describe('isOrganisationId', () => {
  it.each([
    [ORG_ID, true],
    ['A0000000000000000000000A', false],
    ['a000', false],
  ])('treats "%s" as an organisation ID: %s', (value, expected) => {
    expect(isOrganisationId(value)).toBe(expected);
  });
});
