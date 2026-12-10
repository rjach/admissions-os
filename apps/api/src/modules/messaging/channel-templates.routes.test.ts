import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveFieldKey } from '../../platform/field-encryption';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  call,
  describeRouteContracts,
  fakeWithMember,
  type Fake,
} from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { messagingRoutes } from './index';
import { encodeTemplateCursor } from './template-cursor';

const NOW = new Date('2026-12-09T06:00:00.000Z');
const CHANNEL = '777777777777777777777777';
const TEMPLATE_A = '999999999999999999999991';
const TEMPLATE_B = '999999999999999999999992';
const WABA = '300000000000003';
const URL = `/settings/whatsapp/templates?channelAccountId=${CHANNEL}`;

const routes = messagingRoutes({
  setup: { mode: 'off' },
  fieldKey: deriveFieldKey(randomBytes(32)),
  clock: () => NOW,
});

describeRouteContracts(routes, [
  {
    name: 'GET /settings/whatsapp/templates',
    method: 'GET',
    url: URL,
    action: 'whatsapp.read',
    invalid: {
      url: `/settings/whatsapp/templates?channelAccountId=${SYNTHETIC.passportNumber}`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
]);

/** A stored row as the database holds it, with fields the client must not see. */
function storedTemplate(id: string, name: string) {
  return {
    id,
    orgId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    wabaId: WABA,
    name,
    language: 'en_US',
    category: 'utility',
    status: 'approved',
    bodyText: 'Hello {{1}}',
    parameterCount: 1,
    wordingWarning: ['inducement', 'not-a-category'],
    syncedAt: NOW,
  };
}

function withNumber(rows: unknown[] = []): Fake {
  const fake = fakeWithMember();
  fake.tenant.channelAccount?.findUnique?.mockResolvedValue({ wabaId: WABA });
  fake.tenant.messageTemplate?.findMany?.mockResolvedValue(rows);
  return fake;
}

const findManyArgs = (fake: Fake) =>
  fake.tenant.messageTemplate?.findMany?.mock.calls[0]?.[0] as Record<string, unknown>;

describe('GET /settings/whatsapp/templates', () => {
  it('returns only the output fields of one number’s templates, and audits nothing', async () => {
    const fake = withNumber([storedTemplate(TEMPLATE_A, 'synthetic_follow_up')]);
    const response = await call(routes, fake, actorAs('counsellor'), { method: 'GET', url: URL });
    expect(response.json()).toEqual({
      items: [
        {
          id: TEMPLATE_A,
          name: 'synthetic_follow_up',
          language: 'en_US',
          category: 'utility',
          status: 'approved',
          bodyText: 'Hello {{1}}',
          parameterCount: 1,
          wordingWarning: ['inducement'],
          syncedAt: NOW.toISOString(),
        },
      ],
      nextCursor: null,
    });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('loads the number through the tenant client before reading its templates', async () => {
    const fake = withNumber();
    await call(routes, fake, actorAs('owner'), { method: 'GET', url: URL });
    expect(fake.tenant.channelAccount?.findUnique).toHaveBeenCalledWith({
      where: { id: CHANNEL },
      select: { wabaId: true },
    });
    expect(findManyArgs(fake)).toMatchObject({ where: { wabaId: WABA } });
  });

  it('selects only the returned fields, by name then ID, one more than the page', async () => {
    const fake = withNumber();
    await call(routes, fake, actorAs('owner'), { method: 'GET', url: `${URL}&limit=5` });
    expect(findManyArgs(fake)).toMatchObject({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 6,
      select: {
        id: true,
        name: true,
        language: true,
        category: true,
        status: true,
        bodyText: true,
        parameterCount: true,
        wordingWarning: true,
        syncedAt: true,
      },
    });
    expect(Object.keys(findManyArgs(fake).select as object)).toHaveLength(9);
  });

  it('gives a cursor when there is another page, from the last row shown', async () => {
    const fake = withNumber([
      storedTemplate(TEMPLATE_A, 'synthetic_a'),
      storedTemplate(TEMPLATE_B, 'synthetic_b'),
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `${URL}&limit=1`,
    });
    const page = response.json<{ items: { id: string }[]; nextCursor: string | null }>();
    expect(page.items.map((item) => item.id)).toEqual([TEMPLATE_A]);
    expect(page.nextCursor).toBe(encodeTemplateCursor({ name: 'synthetic_a', id: TEMPLATE_A }));
  });

  it('continues after the cursor’s name and ID', async () => {
    const fake = withNumber();
    const cursor = encodeTemplateCursor({ name: 'synthetic_a', id: TEMPLATE_A });
    await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `${URL}&cursor=${encodeURIComponent(cursor)}`,
    });
    expect(findManyArgs(fake)).toMatchObject({
      where: {
        wabaId: WABA,
        OR: [{ name: { gt: 'synthetic_a' } }, { name: 'synthetic_a', id: { gt: TEMPLATE_A } }],
      },
    });
  });

  it('rejects a cursor it did not make without echoing it', async () => {
    const fake = withNumber();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `${URL}&cursor=${SYNTHETIC.passportNumber}`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain(SYNTHETIC.passportNumber);
    expect(fake.tenant.messageTemplate?.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['no number', '/settings/whatsapp/templates'],
    ['an unknown key', `${URL}&orgId=aaaaaaaaaaaaaaaaaaaaaaaa`],
    ['a page larger than allowed', `${URL}&limit=101`],
  ])('rejects a request with %s', async (_what, url) => {
    const response = await call(routes, withNumber(), actorAs('owner'), { method: 'GET', url });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });
});
