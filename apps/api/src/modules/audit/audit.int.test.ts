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

/**
 * The audit log's person filter against the real database. A member's change
 * is written through the real audit writer and then found by filtering on
 * that member, in the list and in the export (QA finding B-016: member events
 * carry no actor kind, so an exact match on "member" found none of them).
 */

let db: Database;
let session: SessionApp;
let org: TestOrganisation;

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  org = await createTestOrganisation(db, 'audit-filter');
  session.signInAs(org.counsellor);
  const created = await session.request('POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
    destinationCountry: 'AU',
    counsellorMemberId: org.counsellor.memberId,
  });
  if (created.statusCode !== 200) throw new Error(`POST /students: ${created.body}`);
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('the audit log filtered by a person', () => {
  it('lists the changes that person made', async () => {
    session.signInAs(org.owner);
    const response = await session.request(
      'GET',
      `/audit-events?memberId=${org.counsellor.memberId}&action=student.create`,
    );
    const page = response.json<{ items: { action: string; actor: { id: string } | null }[] }>();
    expect(page.items.map((event) => event.action)).toEqual(['student.create']);
    expect(page.items[0]?.actor?.id).toBe(org.counsellor.memberId);
  });

  it('exports the changes that person made', async () => {
    session.signInAs(org.owner);
    const response = await session.request('POST', '/audit-events/export', {
      memberId: org.counsellor.memberId,
      action: 'student.create',
    });
    expect(response.json<{ rowCount: number }>().rowCount).toBe(1);
  });

  it('does not list another person’s changes', async () => {
    session.signInAs(org.owner);
    const response = await session.request(
      'GET',
      `/audit-events?memberId=${org.officer.memberId}&action=student.create`,
    );
    expect(response.json<{ items: unknown[] }>().items).toEqual([]);
  });
});
