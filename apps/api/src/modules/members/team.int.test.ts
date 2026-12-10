import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestOrganisation,
} from '../../test/tenant-harness';

/** The team additions against the real database: directory, branches, reassigning work. */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'team-a');
  orgB = await createTestOrganisation(db, 'team-b');
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('organisation A cannot reach organisation B’s members', () => {
  it('does not list them in the directory', async () => {
    session.signInAs(orgA.frontDesk);
    const response = await session.request('GET', '/members/directory?limit=100');
    const ids = response.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    // The harness creates six members per organisation (one per staff role).
    expect(ids).toHaveLength(6);
    expect(ids).not.toContain(orgB.counsellor.memberId);
  });

  it('cannot set their branches', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request(
      'POST',
      `/members/${orgB.counsellor.memberId}/branches`,
      { branchIds: [] },
    );
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('cannot move their work', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request(
      'POST',
      `/members/${orgB.counsellor.memberId}/reassign`,
      { toMemberId: orgA.counsellor.memberId },
    );
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('cannot move its own work to B’s member', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request(
      'POST',
      `/members/${orgA.counsellor.memberId}/reassign`,
      {
        toMemberId: orgB.counsellor.memberId,
      },
    );
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('cannot give its member B’s branch', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request(
      'POST',
      `/members/${orgA.counsellor.memberId}/branches`,
      {
        branchIds: [orgB.branchId],
      },
    );
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('reassigning a leaver’s work', () => {
  it('moves their students, leads, tasks and conversations to a colleague, who then sees them', async () => {
    session.signInAs(orgA.owner);
    const student = await session.request('POST', '/students', {
      fullName: SYNTHETIC.studentName,
      phone: syntheticPhone(),
      branchId: orgA.branchId,
      counsellorMemberId: orgA.counsellor.memberId,
    });
    const studentId = student.json<{ studentId: string }>().studentId;
    await session.request('POST', '/leads', {
      fullName: SYNTHETIC.studentName,
      phone: syntheticPhone(),
      source: 'phone',
      branchId: orgA.branchId,
      ownerMemberId: orgA.counsellor.memberId,
    });
    await session.request('POST', '/tasks', {
      title: 'Synthetic',
      dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      assigneeMemberId: orgA.counsellor.memberId,
    });
    const phone = syntheticPhone();
    const conversation = await runWithContext({ requestId: 'test', actor: orgA.owner.actor }, () =>
      db.tenant.conversation.create({
        data: {
          orgId: orgA.orgId,
          // No channel account is needed to prove the move; any ID will do.
          channelAccountId: '000000000000000000000000',
          contactWaId: `977${phone}`,
          contactPhone: phone,
          assignedMemberId: orgA.counsellor.memberId,
          lastMessageAt: new Date(),
        },
        select: { id: true },
      }),
    );

    const response = await session.request(
      'POST',
      `/members/${orgA.counsellor.memberId}/reassign`,
      { toMemberId: orgA.manager.memberId },
    );
    expect(response.json()).toEqual({
      memberId: orgA.counsellor.memberId,
      students: 1,
      leads: 1,
      tasks: 1,
      conversations: 1,
    });
    const moved = await runWithContext({ requestId: 'test', actor: orgA.owner.actor }, () =>
      db.tenant.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
        select: { assignedMemberId: true },
      }),
    );
    expect(moved.assignedMemberId).toBe(orgA.manager.memberId);
    const read = await session.request('GET', `/students/${studentId}`);
    expect(read.json()).toMatchObject({ counsellor: { id: orgA.manager.memberId } });

    const timeline = await session.request('GET', `/students/${studentId}/timeline`);
    expect(timeline.json<{ items: { action?: string }[] }>().items[0]).toMatchObject({
      action: 'student.assign',
    });
  });
});
