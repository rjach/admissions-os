import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveFieldKey } from '../../platform/field-encryption';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  ORG,
  OTHER_MEMBER,
  RECORD,
  type Fake,
  supportInOrg,
} from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { leadRoutes } from './leads.routes';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const STUDENT = '111111111111111111111111';
const routes = leadRoutes({ clock: () => NOW, fieldKey: deriveFieldKey(randomBytes(32)) });

const enquiry = {
  fullName: SYNTHETIC.studentName,
  phone: '9800000000',
  source: 'walk_in',
  branchId: BRANCH,
};

describeRouteContracts(routes, [
  {
    name: 'GET /leads',
    method: 'GET',
    url: '/leads',
    action: 'lead.read',
    invalid: { url: '/leads?source=SYNTHETIC-SRC', echo: 'SYNTHETIC-SRC' },
  },
  {
    name: 'POST /leads/search',
    method: 'POST',
    url: '/leads/search',
    action: 'lead.search',
    body: { text: SYNTHETIC.studentName },
    invalid: { body: { text: 'x', stage: 'SYNTHETIC-STAGE' }, echo: 'SYNTHETIC-STAGE' },
  },
  {
    name: 'GET /leads/board',
    method: 'GET',
    url: '/leads/board',
    action: 'lead.read',
    invalid: { url: '/leads/board?branchId=SYNTHETIC-B', echo: 'SYNTHETIC-B' },
  },
  {
    name: 'GET /leads/:leadId',
    method: 'GET',
    url: `/leads/${RECORD}`,
    action: 'lead.read',
    readsRecord: true,
  },
  {
    name: 'POST /leads',
    method: 'POST',
    url: '/leads',
    action: 'lead.create',
    body: enquiry,
    invalid: { body: { ...enquiry, phone: 'SYNTHETIC-PHONE-x' }, echo: 'SYNTHETIC-PHONE-x' },
  },
  {
    name: 'PATCH /leads/:leadId',
    method: 'PATCH',
    url: `/leads/${RECORD}`,
    action: 'lead.update',
    body: { nextAction: 'Synthetic call back' },
    invalid: { body: {}, echo: 'nothing-to-echo' },
    readsRecord: true,
  },
  {
    name: 'POST /leads/:leadId/stage',
    method: 'POST',
    url: `/leads/${RECORD}/stage`,
    action: 'lead.update',
    body: { stage: 'qualified' },
    invalid: { body: { stage: 'SYNTHETIC-STAGE' }, echo: 'SYNTHETIC-STAGE' },
    readsRecord: true,
  },
  {
    name: 'POST /leads/:leadId/assign',
    method: 'POST',
    url: `/leads/${RECORD}/assign`,
    action: 'lead.assign',
    body: { ownerMemberId: null },
    invalid: { body: { ownerMemberId: 'SYNTHETIC-M' }, echo: 'SYNTHETIC-M' },
    readsRecord: true,
  },
  {
    name: 'POST /leads/:leadId/contacts',
    method: 'POST',
    url: `/leads/${RECORD}/contacts`,
    action: 'lead.update',
    body: { channel: 'phone', summary: 'Synthetic summary' },
    invalid: { body: { channel: 'SYNTHETIC-CH' }, echo: 'SYNTHETIC-CH' },
    readsRecord: true,
  },
  {
    name: 'POST /leads/:leadId/convert',
    method: 'POST',
    url: `/leads/${RECORD}/convert`,
    action: 'lead.convert',
    body: {},
    invalid: { body: { counsellorMemberId: 'SYNTHETIC-M' }, echo: 'SYNTHETIC-M' },
    readsRecord: true,
  },
  {
    name: 'GET /leads/:leadId/notes',
    method: 'GET',
    url: `/leads/${RECORD}/notes`,
    action: 'lead.read',
    readsRecord: true,
  },
]);

function withLead(fake: Fake, stage = 'new') {
  fake.tenant.lead?.findFirst?.mockResolvedValue({
    id: RECORD,
    stage,
    branchId: BRANCH,
    ownerMemberId: ME,
    firstContactAt: null,
  });
  return fake;
}

describe('POST /leads', () => {
  it('creates a lead owned by the counsellor who took the enquiry', async () => {
    const fake = fakeWithMember();
    fake.tenant.branch?.findFirst?.mockResolvedValue({ id: BRANCH });
    fake.tenant.lead?.create?.mockResolvedValue({ id: RECORD });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: '/leads',
      body: { ...enquiry, phone: '+977 980-000-0000' },
    });
    expect(response.json()).toEqual({ leadId: RECORD, created: true, visible: true });
    expect(fake.tenant.lead?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          ownerMemberId: ME,
          phoneKey: '9800000000',
          stage: 'new',
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['lead.enquiry']);
  });

  it('leaves a front desk enquiry unassigned', async () => {
    const fake = fakeWithMember();
    fake.tenant.branch?.findFirst?.mockResolvedValue({ id: BRANCH });
    fake.tenant.lead?.create?.mockResolvedValue({ id: RECORD });
    await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: '/leads',
      body: enquiry,
    });
    expect(fake.tenant.lead?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ ownerMemberId: null }) as unknown,
      }),
    );
  });

  it('returns the existing lead for a known number instead of forking it', async () => {
    const fake = fakeWithMember();
    fake.tenant.lead?.findFirst?.mockResolvedValue({ id: RECORD });
    fake.tenant.lead?.count?.mockResolvedValue(0);
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: '/leads',
      body: enquiry,
    });
    expect(response.json()).toEqual({ leadId: RECORD, created: false, visible: false });
    expect(fake.tenant.lead?.create).not.toHaveBeenCalled();
  });

  it('refuses a front desk giving the lead to a counsellor', async () => {
    const fake = fakeWithMember();
    fake.tenant.branch?.findFirst?.mockResolvedValue({ id: BRANCH });
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: '/leads',
      body: { ...enquiry, ownerMemberId: OTHER_MEMBER },
    });
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('GET /leads', () => {
  it('limits front desk to their branches', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('front_desk'), { method: 'GET', url: '/leads' });
    const where = JSON.stringify(fake.tenant.lead?.findMany?.mock.calls[0]?.[0]);
    expect(where).toContain(`"branchId":{"in":["${BRANCH}"]}`);
  });
});

describe('GET /leads/board', () => {
  it('returns a column for every stage with its count', async () => {
    const fake = fakeWithMember();
    fake.tenant.lead?.count?.mockResolvedValue(3);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/leads/board',
    });
    const body = response.json<{ columns: { stage: string; count: number }[] }>();
    expect(body.columns.map((column) => [column.stage, column.count])).toEqual([
      ['new', 3],
      ['contacted', 3],
      ['qualified', 3],
      ['converted', 3],
      ['lost', 3],
    ]);
  });
});

describe('POST /leads/:leadId/stage', () => {
  it.each([
    ['new', 'converted'],
    ['converted', 'contacted'],
    ['contacted', 'new'],
  ])('refuses a move from %s to %s', async (from, to) => {
    const fake = withLead(fakeWithMember(), from);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/leads/${RECORD}/stage`,
      body: { stage: to },
    });
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('reopens a lost lead', async () => {
    const fake = withLead(fakeWithMember(), 'lost');
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: `/leads/${RECORD}/stage`,
      body: { stage: 'contacted' },
    });
    expect(response.json()).toEqual({ leadId: RECORD });
    expect(auditActionsOf(fake.tenant)).toEqual(['lead.stage_change']);
  });
});

describe('POST /leads/:leadId/contacts', () => {
  it('records the contact, keeps the summary as a note and moves a new lead to contacted', async () => {
    const fake = withLead(fakeWithMember());
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/leads/${RECORD}/contacts`,
      body: {
        channel: 'phone',
        summary: 'Synthetic summary',
        nextAction: 'Synthetic call back',
        nextActionDueAt: '2026-12-08T04:00:00.000Z',
      },
    });
    expect(response.json()).toEqual({ leadId: RECORD });
    expect(fake.tenant.lead?.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stage: 'contacted',
          lastContactAt: NOW,
          firstContactAt: NOW,
          lastContactChannel: 'phone',
        }) as unknown,
      }),
    );
    expect(fake.tenant.note?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ leadId: RECORD, kind: 'contact' }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['lead.contact']);
  });

  it('refuses a converted lead', async () => {
    const fake = withLead(fakeWithMember(), 'converted');
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/leads/${RECORD}/contacts`,
      body: { channel: 'phone' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});

describe('POST /leads/:leadId/convert', () => {
  function convertible(fake: Fake) {
    withLead(fake, 'qualified');
    fake.tenant.lead?.findUniqueOrThrow?.mockResolvedValue({
      fullName: SYNTHETIC.studentName,
      phone: '9800000000',
      email: null,
      destinationCountry: 'AU',
      preferredIntake: '2027-02',
      levelSought: 'bachelor',
    });
    fake.tenant.branch?.findFirst?.mockResolvedValue({ id: BRANCH });
    fake.tenant.student?.create?.mockResolvedValue({ id: STUDENT });
    return fake;
  }

  it('creates the student from the lead, marks it converted and audits on the student', async () => {
    const fake = convertible(fakeWithMember());
    // The lead's owner is still an active counsellor, so they carry on.
    fake.tenant.membership?.findFirst?.mockImplementation((args: { where?: { id?: string } }) =>
      Promise.resolve({ id: args.where?.id ?? ME }),
    );
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/leads/${RECORD}/convert`,
      body: {},
    });
    expect(response.json()).toEqual({ leadId: RECORD, studentId: STUDENT });
    expect(fake.tenant.student?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          leadId: RECORD,
          counsellorMemberId: ME,
          intake: '2027-02',
          branchId: BRANCH,
        }) as unknown,
      }),
    );
    expect(fake.tenant.lead?.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { stage: 'converted', studentId: STUDENT } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['lead.convert']);
    expect(fake.tenant.auditEvent?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ resourceType: 'student', resourceId: STUDENT }) as unknown,
      }),
    );
  });

  it('refuses a lost lead', async () => {
    const fake = withLead(fakeWithMember(), 'lost');
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/leads/${RECORD}/convert`,
      body: {},
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('fails the whole conversion when the lead changed meanwhile', async () => {
    const fake = convertible(fakeWithMember());
    fake.tenant.lead?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/leads/${RECORD}/convert`,
      body: {},
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('POST /leads/search', () => {
  it('audits the search and never stores the text in the event', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: '/leads/search',
      body: { text: SYNTHETIC.studentName },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['lead.search']);
    expect(JSON.stringify(fake.tenant.auditEvent?.create?.mock.calls)).not.toContain(
      SYNTHETIC.studentName,
    );
  });

  it('matches the text as literal characters, within the person’s scope', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: '/leads/search',
      body: { text: '.*(' },
    });
    const where = JSON.stringify(fake.tenant.lead?.findMany?.mock.calls[0]?.[0]);
    expect(where).toContain(String.raw`\\.\\*\\(`);
    expect(where).toContain('ownerMemberId');
  });
});

describe('/leads/search in a support session', () => {
  it('runs, audited as support with the search event, without a membership', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, supportInOrg(), {
      method: 'POST',
      url: '/leads/search',
      body: { text: SYNTHETIC.studentName },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['support.read', 'lead.search']);
    expect(fake.tenant.membership?.findFirst).not.toHaveBeenCalled();
    expect(JSON.stringify(fake.tenant.auditEvent?.create?.mock.calls)).not.toContain(
      SYNTHETIC.studentName,
    );
  });
});
