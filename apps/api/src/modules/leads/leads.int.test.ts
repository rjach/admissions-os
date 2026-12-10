import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type Database } from '../../platform/db/database';
import { SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestMember,
  type TestOrganisation,
} from '../../test/tenant-harness';

/** Leads against the real database: isolation between organisations, scope, duplicates, conversion. */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;
let leadOfB: string;
let phoneOfB: string;

async function enquiry(
  member: TestMember,
  org: TestOrganisation,
  extra: Record<string, unknown> = {},
) {
  session.signInAs(member);
  return session.request('POST', '/leads', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    source: 'walk_in',
    branchId: org.branchId,
    ...extra,
  });
}

async function newLead(member: TestMember, org: TestOrganisation, extra = {}): Promise<string> {
  const response = await enquiry(member, org, extra);
  if (response.statusCode !== 200) throw new Error(`create lead: ${response.body}`);
  return response.json<{ leadId: string }>().leadId;
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'leads-a');
  orgB = await createTestOrganisation(db, 'leads-b');
  phoneOfB = syntheticPhone();
  leadOfB = await newLead(orgB.counsellor, orgB, { phone: phoneOfB });
  await session.request('POST', `/leads/${leadOfB}/contacts`, {
    channel: 'phone',
    summary: 'Synthetic summary for B',
  });
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('organisation A cannot reach organisation B’s lead', () => {
  it.each<[string, 'GET' | 'POST' | 'PATCH', string, Record<string, unknown> | undefined]>([
    ['read', 'GET', '', undefined],
    ['read its notes', 'GET', '/notes', undefined],
    ['change it', 'PATCH', '', { nextAction: 'Taken over' }],
    ['change its stage', 'POST', '/stage', { stage: 'lost' }],
    ['assign it', 'POST', '/assign', { ownerMemberId: null }],
    ['record a contact', 'POST', '/contacts', { channel: 'phone' }],
    ['convert it', 'POST', '/convert', {}],
  ])('cannot %s', async (_label, method, suffix, body) => {
    session.signInAs(orgA.owner);
    const response = await session.request(method, `/leads/${leadOfB}${suffix}`, body);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('does not list it or show it on the board', async () => {
    session.signInAs(orgA.owner);
    const listed = await session.request('GET', '/leads?limit=100');
    expect(listed.json<{ items: { id: string }[] }>().items.map((item) => item.id)).not.toContain(
      leadOfB,
    );
    const board = await session.request('GET', '/leads/board');
    const onBoard = board
      .json<{ columns: { items: { id: string }[] }[] }>()
      .columns.flatMap((column) => column.items.map((item) => item.id));
    expect(onBoard).not.toContain(leadOfB);
  });

  it('does not find it by search', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', '/leads/search', { text: phoneOfB });
    expect(response.statusCode).toBe(200);
    expect(response.json<{ items: { id: string }[] }>().items.map((item) => item.id)).not.toContain(
      leadOfB,
    );
  });

  it('makes a new lead for the same phone number in its own organisation', async () => {
    const response = await enquiry(orgA.frontDesk, orgA, { phone: phoneOfB });
    expect(response.json()).toMatchObject({ created: true });
    expect(response.json<{ leadId: string }>().leadId).not.toBe(leadOfB);
  });

  it('left it unchanged', async () => {
    session.signInAs(orgB.owner);
    const response = await session.request('GET', `/leads/${leadOfB}`);
    expect(response.json()).toMatchObject({ stage: 'contacted', nextAction: null });
  });
});

describe('inside one organisation', () => {
  it('matches a known number in another format instead of forking', async () => {
    const phone = syntheticPhone();
    const first = await newLead(orgA.counsellor, orgA, { phone });
    const again = await enquiry(orgA.frontDesk, orgA, { phone: `+977 ${phone}` });
    expect(again.json()).toEqual({ leadId: first, created: false, visible: true });
  });

  it('shows a counsellor only the leads they own', async () => {
    const own = await newLead(orgA.counsellor, orgA);
    const unassigned = await newLead(orgA.frontDesk, orgA);
    session.signInAs(orgA.counsellor);
    expect((await session.request('GET', `/leads/${own}`)).statusCode).toBe(200);
    expect((await session.request('GET', `/leads/${unassigned}`)).statusCode).toBe(404);
  });

  it('lets a manager assign, and the new owner then sees it', async () => {
    const lead = await newLead(orgA.frontDesk, orgA);
    session.signInAs(orgA.manager);
    const assigned = await session.request('POST', `/leads/${lead}/assign`, {
      ownerMemberId: orgA.counsellor.memberId,
    });
    expect(assigned.statusCode).toBe(200);
    session.signInAs(orgA.counsellor);
    expect((await session.request('GET', `/leads/${lead}`)).statusCode).toBe(200);
  });

  it('records a contact, then converts the lead into a student with its notes', async () => {
    const lead = await newLead(orgA.counsellor, orgA, { preferredIntake: '2027-07' });
    session.signInAs(orgA.counsellor);
    await session.request('POST', `/leads/${lead}/contacts`, {
      channel: 'walk_in',
      summary: 'Synthetic first visit',
      nextAction: 'Synthetic call back',
      nextActionDueAt: '2026-12-08T04:00:00.000Z',
    });
    const read = await session.request('GET', `/leads/${lead}`);
    expect(read.json()).toMatchObject({ stage: 'contacted', nextAction: 'Synthetic call back' });

    const converted = await session.request('POST', `/leads/${lead}/convert`, {});
    expect(converted.statusCode).toBe(200);
    const { studentId } = converted.json<{ studentId: string }>();

    const student = await session.request('GET', `/students/${studentId}`);
    expect(student.json()).toMatchObject({
      leadId: lead,
      intake: '2027-07',
      counsellor: { id: orgA.counsellor.memberId },
    });
    const timeline = await session.request('GET', `/students/${studentId}/timeline`);
    const kinds = timeline.json<{ items: { kind: string; action?: string }[] }>().items;
    expect(kinds).toContainEqual(expect.objectContaining({ kind: 'note' }));
    expect(kinds).toContainEqual(expect.objectContaining({ action: 'lead.convert' }));

    const twice = await session.request('POST', `/leads/${lead}/convert`, {});
    expect(twice.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('finds a lead by name or phone, as literal text, only within the person’s scope', async () => {
    const phone = syntheticPhone();
    const own = await newLead(orgA.counsellor, orgA, {
      fullName: 'Synthetic Searchable Lead',
      phone,
    });
    const notOwn = await newLead(orgA.frontDesk, orgA, { fullName: 'Synthetic Searchable Lead' });
    session.signInAs(orgA.counsellor);
    const byName = await session.request('POST', '/leads/search', { text: 'searchable LEAD' });
    const ids = byName.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(ids).toContain(own);
    expect(ids).not.toContain(notOwn);
    const byPhone = await session.request('POST', '/leads/search', { text: phone.slice(-6) });
    expect(byPhone.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toContain(own);
    const odd = await session.request('POST', '/leads/search', { text: '.*(' });
    expect(odd.json()).toEqual({ items: [], nextCursor: null });
  });

  it('refuses a documentation officer', async () => {
    session.signInAs(orgA.officer);
    expect((await session.request('GET', '/leads')).statusCode).toBe(403);
  });
});
