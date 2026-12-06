import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type Database } from '../../platform/db/database';
import { SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestOrganisation,
} from '../../test/tenant-harness';

/** Settings against the real database: each organisation sees and changes only its own. */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'settings-a');
  orgB = await createTestOrganisation(db, 'settings-b');
  session.signInAs(orgB.owner);
  await session.request('PUT', '/organisation', {
    legalName: 'Synthetic B Pvt Ltd',
    licenceNumber: 'SYNTHETIC-LIC-B',
  });
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('organisation settings', () => {
  it('shows each organisation only its own legal details', async () => {
    session.signInAs(orgA.owner);
    const before = await session.request('GET', '/organisation');
    expect(before.json()).toMatchObject({ id: orgA.orgId, legalName: null, licenceNumber: null });
    await session.request('PUT', '/organisation', {
      legalName: 'Synthetic A Pvt Ltd',
      licenceNumber: 'SYNTHETIC-LIC-A',
    });
    await session.request('PUT', '/organisation', {
      legalName: 'Synthetic A Private Limited',
      licenceNumber: 'SYNTHETIC-LIC-A',
    });
    const after = await session.request('GET', '/organisation');
    expect(after.json()).toMatchObject({ legalName: 'Synthetic A Private Limited' });

    session.signInAs(orgB.owner);
    const ofB = await session.request('GET', '/organisation');
    expect(ofB.json()).toMatchObject({ id: orgB.orgId, legalName: 'Synthetic B Pvt Ltd' });
  });

  it('refuses a counsellor changing them', async () => {
    session.signInAs(orgA.counsellor);
    const response = await session.request('PUT', '/organisation', {
      legalName: 'Synthetic',
      licenceNumber: 'SYNTHETIC',
    });
    expect(response.statusCode).toBe(403);
  });
});

describe('branches', () => {
  it.each<[string, 'PATCH' | 'POST', string, Record<string, unknown> | undefined]>([
    ['rename', 'PATCH', '', { name: 'Taken over' }],
    ['close', 'POST', '/close', undefined],
  ])('organisation A cannot %s B’s branch', async (_label, method, suffix, body) => {
    session.signInAs(orgA.owner);
    const response = await session.request(method, `/branches/${orgB.branchId}${suffix}`, body);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('lists only its own branches, and B’s branch is unchanged', async () => {
    session.signInAs(orgA.owner);
    const listed = await session.request('GET', '/branches?limit=100');
    const ids = listed.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(ids).toEqual([orgA.branchId]);
    session.signInAs(orgB.owner);
    const ofB = await session.request('GET', '/branches');
    expect(ofB.json()).toMatchObject({ items: [{ name: 'Main', status: 'open' }] });
  });

  it('allows the same branch name in two organisations, not twice in one', async () => {
    session.signInAs(orgA.owner);
    const duplicate = await session.request('POST', '/branches', { name: 'Main' });
    expect(duplicate.json()).toMatchObject({ error: { code: 'conflict' } });
    const created = await session.request('POST', '/branches', { name: 'Pokhara' });
    expect(created.statusCode).toBe(200);
  });

  it('closes a branch only once nothing works in it, and then refuses new students there', async () => {
    session.signInAs(orgA.owner);
    const created = await session.request('POST', '/branches', {
      name: 'Synthetic closing',
      address: 'Synthetic street',
    });
    const branchId = created.json<{ branchId: string }>().branchId;
    const student = await session.request('POST', '/students', {
      fullName: SYNTHETIC.studentName,
      phone: syntheticPhone(),
      branchId,
    });
    const studentId = student.json<{ studentId: string }>().studentId;
    const blocked = await session.request('POST', `/branches/${branchId}/close`);
    expect(blocked.json()).toMatchObject({ error: { code: 'conflict' } });

    await session.request('PATCH', `/students/${studentId}`, { branchId: orgA.branchId });
    const closed = await session.request('POST', `/branches/${branchId}/close`);
    expect(closed.statusCode).toBe(200);
    const refused = await session.request('POST', '/students', {
      fullName: SYNTHETIC.studentName,
      phone: syntheticPhone(),
      branchId,
    });
    expect(refused.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});
