import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { auditActionsOf } from '../../test/fake-tenant';
import { createFakeStorage } from '../../test/fake-storage';
import {
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ORG,
  RECORD,
  type Fake,
} from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { agreementRoutes } from './agreements.routes';

const AGREEMENT = '444444444444444444444444';
const TEMPLATE = '555555555555555555555555';
const NOW = new Date('2026-12-06T10:00:00.000Z');
const routes = agreementRoutes({ storage: createFakeStorage().storage, clock: () => NOW });

describeRouteContracts(routes, [
  {
    name: 'GET /students/:studentId/agreements',
    method: 'GET',
    url: `/students/${RECORD}/agreements`,
    action: 'agreement.read',
    invalid: { url: `/students/${RECORD}/agreements?limit=SYNTHETIC-L`, echo: 'SYNTHETIC-L' },
    readsRecord: true,
  },
  {
    name: 'GET /students/:studentId/agreements/:agreementId',
    method: 'GET',
    url: `/students/${RECORD}/agreements/${AGREEMENT}`,
    action: 'agreement.read',
    invalid: { url: `/students/${RECORD}/agreements/SYNTHETIC-A`, echo: 'SYNTHETIC-A' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/agreements',
    method: 'POST',
    url: `/students/${RECORD}/agreements`,
    action: 'agreement.manage',
    body: { templateId: TEMPLATE, fees: 'Counselling fee NPR 0 (synthetic)' },
    invalid: { body: { templateId: TEMPLATE, orgId: ORG }, echo: ORG },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/agreements/:agreementId/sent',
    method: 'POST',
    url: `/students/${RECORD}/agreements/${AGREEMENT}/sent`,
    action: 'agreement.manage',
    body: { channel: 'in_person' },
    invalid: { body: { channel: 'SYNTHETIC-CHANNEL' }, echo: 'SYNTHETIC-CHANNEL' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/agreements/:agreementId/upload-ticket',
    method: 'POST',
    url: `/students/${RECORD}/agreements/${AGREEMENT}/upload-ticket`,
    action: 'agreement.manage',
    readsRecord: true,
  },
]);

const AGREEMENT_BODY =
  'Agreement between {{organisation.legal_name}} ({{organisation.licence_number}}) and {{student.full_name}}. Fees: {{agreement.fees}}';

function withTemplate(fake: Fake = fakeWithMember()): Fake {
  fake.tenant.student?.findFirst?.mockResolvedValue({
    id: RECORD,
    branchId: BRANCH,
    destinationCountry: 'AU',
  });
  fake.tenant.student?.findUniqueOrThrow?.mockResolvedValue({
    fullName: SYNTHETIC.studentName,
    phone: SYNTHETIC.phone,
    email: null,
    intake: '2027-02',
    destinationCountry: 'AU',
    branchId: BRANCH,
  });
  fake.tenant.template?.findFirst?.mockResolvedValue({ id: TEMPLATE, currentVersion: 3 });
  fake.tenant.templateVersion?.findFirst?.mockResolvedValue({
    id: RECORD,
    version: 3,
    body: AGREEMENT_BODY,
  });
  fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
    legalName: 'Synthetic Consultancy Pvt Ltd',
    licenceNumber: 'SYNTHETIC-LICENCE-000',
  });
  fake.tenant.serviceAgreement?.create?.mockResolvedValue({ id: AGREEMENT });
  return fake;
}

const generate = (fake: Fake, body: Record<string, unknown>) =>
  call(routes, fake, actorAs('counsellor'), {
    method: 'POST',
    url: `/students/${RECORD}/agreements`,
    body: { templateId: TEMPLATE, ...body },
  });

describe('POST /students/:studentId/agreements', () => {
  it('fills the template version, voids open agreements and records the hash', async () => {
    const fake = withTemplate();
    const response = await generate(fake, { fees: 'Counselling fee (synthetic)' });
    expect(response.json()).toEqual({ studentId: RECORD, agreementId: AGREEMENT });
    const text = `Agreement between Synthetic Consultancy Pvt Ltd (SYNTHETIC-LICENCE-000) and ${SYNTHETIC.studentName}. Fees: Counselling fee (synthetic)`;
    expect(fake.tenant.serviceAgreement?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          templateVersion: 3,
          renderedText: text,
          renderedSha256: createHash('sha256').update(text, 'utf8').digest('hex'),
        }) as unknown,
      }),
    );
    expect(fake.tenant.serviceAgreement?.updateMany).toHaveBeenCalledWith({
      where: { studentId: RECORD, status: { in: ['draft', 'sent'] } },
      data: { status: 'void', voidedAt: NOW },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['agreement.generate']);
  });

  it('names each detail the agreement needs that is not recorded, and creates nothing', async () => {
    const fake = withTemplate();
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue(null);
    const response = await generate(fake, {});
    expect(response.json()).toMatchObject({
      error: {
        code: 'invalid_input',
        issues: [
          { path: 'placeholder.organisation.legal_name' },
          { path: 'placeholder.organisation.licence_number' },
          { path: 'placeholder.agreement.fees' },
        ],
      },
    });
    expect(fake.tenant.serviceAgreement?.create).not.toHaveBeenCalled();
  });

  it('refuses per-student text that promises an outcome', async () => {
    const fake = withTemplate();
    const response = await generate(fake, { fees: 'Full refund if the visa is not guaranteed' });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('guaranteed');
    expect(fake.tenant.serviceAgreement?.create).not.toHaveBeenCalled();
  });
});

describe('POST .../sent', () => {
  it('refuses to record handing over a signed agreement', async () => {
    const fake = withTemplate();
    fake.tenant.serviceAgreement?.findFirst?.mockResolvedValue({ id: AGREEMENT, status: 'signed' });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/students/${RECORD}/agreements/${AGREEMENT}/sent`,
      body: { channel: 'in_person' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('GET /students/:studentId/agreements/:agreementId', () => {
  it('returns only the fields of the output schema', async () => {
    const fake = withTemplate();
    fake.tenant.serviceAgreement?.findFirst?.mockResolvedValue({
      id: AGREEMENT,
      status: 'draft',
      templateId: TEMPLATE,
      templateVersion: 3,
      generatedAt: NOW,
      generatedByMemberId: RECORD,
      sentAt: null,
      sentChannel: null,
      signedAt: null,
      signatureMethod: null,
      renderedText: 'Synthetic text',
      renderedSha256: '0'.repeat(64),
      signedDocumentId: null,
      orgId: ORG,
      storageKey: 'org/internal',
    });
    const response = await call(routes, fake, actorAs('documentation_officer'), {
      method: 'GET',
      url: `/students/${RECORD}/agreements/${AGREEMENT}`,
    });
    const body = response.json<Record<string, unknown>>();
    expect(body).not.toHaveProperty('orgId');
    expect(body).not.toHaveProperty('storageKey');
    expect(body).not.toHaveProperty('signedDocumentId');
    expect(body).toMatchObject({ id: AGREEMENT, status: 'draft', signedDocument: null });
  });
});
