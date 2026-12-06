import { describe, expect, it } from 'vitest';
import { findForbiddenWording } from '../ai';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  call,
  describeRouteContracts,
  fakeWithMember,
  ORG,
  RECORD,
} from '../../test/route-contract';
import { scanPlaceholders } from '@aos/shared';
import { DEFAULT_TEMPLATES } from './default-templates';
import { templateRoutes } from './templates.routes';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const routes = templateRoutes({ clock: () => NOW });
const createBody = {
  kind: 'letter',
  name: 'Synthetic letter',
  language: 'en',
  body: 'Dear {{student.full_name}}',
};

describeRouteContracts(routes, [
  {
    name: 'GET /templates',
    method: 'GET',
    url: '/templates',
    action: 'template.read',
    invalid: { url: '/templates?kind=SYNTHETIC-KIND', echo: 'SYNTHETIC-KIND' },
  },
  {
    name: 'GET /templates/:templateId',
    method: 'GET',
    url: `/templates/${RECORD}`,
    action: 'template.read',
    invalid: { url: '/templates/SYNTHETIC-T', echo: 'SYNTHETIC-T' },
    readsRecord: true,
  },
  {
    name: 'GET /templates/:templateId/versions',
    method: 'GET',
    url: `/templates/${RECORD}/versions`,
    action: 'template.read',
    invalid: { url: `/templates/${RECORD}/versions?limit=SYNTHETIC-L`, echo: 'SYNTHETIC-L' },
    readsRecord: true,
  },
  {
    name: 'POST /templates',
    method: 'POST',
    url: '/templates',
    action: 'template.manage',
    body: createBody,
    invalid: { body: { ...createBody, kind: 'SYNTHETIC-KIND' }, echo: 'SYNTHETIC-KIND' },
  },
  {
    name: 'POST /templates/defaults',
    method: 'POST',
    url: '/templates/defaults',
    action: 'template.manage',
  },
  {
    name: 'POST /templates/:templateId/versions',
    method: 'POST',
    url: `/templates/${RECORD}/versions`,
    action: 'template.manage',
    body: { body: 'Hello {{student.full_name}}' },
    invalid: { body: { body: 'x', orgId: ORG }, echo: ORG },
    readsRecord: true,
  },
  {
    name: 'PATCH /templates/:templateId',
    method: 'PATCH',
    url: `/templates/${RECORD}`,
    action: 'template.manage',
    body: { archived: true },
    invalid: { body: { name: 'x', colour: 'SYNTHETIC-COLOUR' }, echo: 'SYNTHETIC-COLOUR' },
    readsRecord: true,
  },
]);

const create = (body: Record<string, unknown>, fake = fakeWithMember()) =>
  call(routes, fake, actorAs('owner'), { method: 'POST', url: '/templates', body });

describe('POST /templates', () => {
  it('creates the template and its first version, and audits', async () => {
    const fake = fakeWithMember();
    fake.tenant.template?.create?.mockResolvedValue({ id: RECORD });
    const response = await create(createBody, fake);
    expect(response.json()).toEqual({ templateId: RECORD, version: 1 });
    expect(fake.tenant.templateVersion?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          version: 1,
          placeholders: ['student.full_name'],
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['template.create']);
  });

  it.each([
    ['a placeholder that does not exist', 'Passport: {{student.passport_number}}'],
    ['an agreement placeholder in a letter', 'Fees: {{agreement.fees}}'],
    ['a promised outcome', 'Your visa is guaranteed with us'],
    ['an outcome prediction', 'Students like you have a 95% visa success rate'],
    ['a verdict on a document', 'We reject any fake document'],
  ])('refuses %s without echoing the text', async (_label, body) => {
    const fake = fakeWithMember();
    const response = await create({ ...createBody, body }, fake);
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain(body);
    expect(fake.tenant.template?.create).not.toHaveBeenCalled();
  });
});

describe('POST /templates/:templateId/versions', () => {
  it('saves a new version without touching the old one', async () => {
    const fake = fakeWithMember();
    fake.tenant.template?.findUnique?.mockResolvedValue({
      id: RECORD,
      kind: 'letter',
      name: 'Synthetic',
      language: 'en',
      currentVersion: 4,
      defaultKey: null,
      archivedAt: null,
      updatedAt: NOW,
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/templates/${RECORD}/versions`,
      body: { body: 'Hello {{student.full_name}}' },
    });
    expect(response.json()).toEqual({ templateId: RECORD, version: 5 });
    expect(fake.tenant.template?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, currentVersion: 4 },
      data: { currentVersion: 5 },
    });
    expect(fake.tenant.templateVersion?.update).not.toHaveBeenCalled();
  });
});

describe('POST /templates/defaults', () => {
  it('installs only the defaults the organisation does not have', async () => {
    const fake = fakeWithMember();
    const [first] = DEFAULT_TEMPLATES;
    fake.tenant.template?.findMany?.mockResolvedValue([{ defaultKey: first?.key }]);
    fake.tenant.template?.create?.mockResolvedValue({ id: RECORD });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/templates/defaults',
    });
    expect(response.json()).toEqual({ installed: DEFAULT_TEMPLATES.length - 1 });
    expect(auditActionsOf(fake.tenant)).toEqual(['template.install_defaults']);
  });
});

describe('default templates', () => {
  it.each(DEFAULT_TEMPLATES.map((template) => [template.key, template] as const))(
    '%s passes the wording filter and uses only known placeholders',
    (_key, template) => {
      expect(findForbiddenWording(template.body)).toBeUndefined();
      expect(scanPlaceholders(template.kind, template.body).ok).toBe(true);
    },
  );

  it('states that no outcome is promised in the agreement', () => {
    const agreement = DEFAULT_TEMPLATES.find((template) => template.kind === 'agreement');
    expect(agreement?.body).toContain('does not promise any visa decision or admission outcome');
  });
});
