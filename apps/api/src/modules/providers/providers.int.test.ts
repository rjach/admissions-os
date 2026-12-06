import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type Database } from '../../platform/db/database';
import {
  buildSessionApp,
  createTestOrganisation,
  type SessionApp,
  type TestOrganisation,
} from '../../test/tenant-harness';

/**
 * Providers against the real database, through the real routes. Organisation
 * A tries every provider route on organisation B's provider and gets
 * not_found; the conditional "current check" write is proved on MongoDB.
 */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;
let providerOfB: string;

const SOURCE = 'https://register.synthetic.invalid/provider';

async function createProvider(
  org: TestOrganisation,
  name = 'Synthetic Institute',
): Promise<string> {
  session.signInAs(org.owner);
  const response = await session.request('POST', '/providers', {
    name,
    destinationCountry: 'AU',
    channel: 'direct',
    agreementStartsOn: '2026-01-01',
  });
  if (response.statusCode !== 200) throw new Error(`create provider: ${response.body}`);
  return response.json<{ providerId: string }>().providerId;
}

function todayOf(session: SessionApp): string {
  return session.clock.now().toISOString().slice(0, 10);
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'providers-a');
  orgB = await createTestOrganisation(db, 'providers-b');
  providerOfB = await createProvider(orgB, 'Synthetic Institute B');
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('organisation A cannot reach organisation B’s provider', () => {
  it.each<[string, 'GET' | 'POST' | 'PATCH', string, Record<string, unknown> | undefined]>([
    ['read', 'GET', '', undefined],
    ['read the checks', 'GET', '/registration-checks', undefined],
    ['change it', 'PATCH', '', { name: 'Taken over' }],
    [
      'record a check',
      'POST',
      '/registration-checks',
      { status: 'not_registered', sourceUrl: SOURCE, checkedOn: '2026-12-01' },
    ],
  ])('cannot %s', async (_label, method, suffix, body) => {
    session.signInAs(orgA.owner);
    const response = await session.request(method, `/providers/${providerOfB}${suffix}`, body);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('does not list it', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('GET', '/providers?limit=100');
    const ids = response.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(ids).not.toContain(providerOfB);
  });

  it('left it unchanged, with no check recorded', async () => {
    session.signInAs(orgB.owner);
    const response = await session.request('GET', `/providers/${providerOfB}`);
    expect(response.json()).toMatchObject({
      name: 'Synthetic Institute B',
      registration: null,
      gates: ['registration_missing'],
    });
  });
});

describe('registration checks', () => {
  let provider: string;

  beforeAll(async () => {
    provider = await createProvider(orgA);
  });

  it('opens the gate with a registered check of today', async () => {
    session.signInAs(orgA.manager);
    const recorded = await session.request('POST', `/providers/${provider}/registration-checks`, {
      status: 'registered',
      registrationCode: 'synth01',
      sourceUrl: SOURCE,
      checkedOn: todayOf(session),
    });
    expect(recorded.json()).toMatchObject({ isCurrent: true });
    const read = await session.request('GET', `/providers/${provider}`);
    expect(read.json()).toMatchObject({
      gates: [],
      registration: { status: 'registered', registrationCode: 'SYNTH01' },
      currentCheck: { sourceUrl: SOURCE, recordedBy: { id: orgA.manager.memberId } },
    });
  });

  it('keeps an older check as history without making it current', async () => {
    session.signInAs(orgA.owner);
    const older = await session.request('POST', `/providers/${provider}/registration-checks`, {
      status: 'not_registered',
      sourceUrl: SOURCE,
      checkedOn: '2026-01-01',
    });
    expect(older.json()).toMatchObject({ isCurrent: false });
    const read = await session.request('GET', `/providers/${provider}`);
    expect(read.json()).toMatchObject({ registration: { status: 'registered' }, gates: [] });
    const history = await session.request('GET', `/providers/${provider}/registration-checks`);
    expect(history.json<{ items: unknown[] }>().items).toHaveLength(2);
  });

  it('refuses a counsellor who tries to record a check', async () => {
    session.signInAs(orgA.counsellor);
    const response = await session.request('POST', `/providers/${provider}/registration-checks`, {
      status: 'registered',
      registrationCode: 'SYNTH01',
      sourceUrl: SOURCE,
      checkedOn: todayOf(session),
    });
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('archiving', () => {
  it('moves a provider from the active list to the archived list', async () => {
    const provider = await createProvider(orgA, 'Synthetic Archived Institute');
    session.signInAs(orgA.owner);
    await session.request('PATCH', `/providers/${provider}`, { archived: true });
    const active = await session.request('GET', '/providers?limit=100');
    const archived = await session.request('GET', '/providers?status=archived&limit=100');
    const idsOf = (response: typeof active) =>
      response.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(idsOf(active)).not.toContain(provider);
    expect(idsOf(archived)).toContain(provider);
  });
});
