import { fileURLToPath } from 'node:url';
import { VAT_RATE_FIGURE_CODE, type PlatformRole } from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import { describe, expect, it, vi } from 'vitest';
import type { AdminActor } from '../../platform/admin-auth/admin-session';
import type { Database } from '../../platform/db/database';
import { buildApp } from '../../platform/http/app';
import { createLogger } from '../../platform/logger';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { sessionOf } from '../../test/session-actor';
import { adminInvoiceRoutes } from './admin-invoices.routes';

const WEB_ORIGIN = 'http://localhost:5173';
const ADMIN_ORIGIN = 'http://localhost:5174';
const FROM_ADMIN = { origin: ADMIN_ORIGIN };
const STAFF = 'dddddddddddddddddddddddd';
const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const INVOICE = '111111111111111111111111';
const NOW = new Date('2027-01-10T08:00:00.000Z');
const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));
const packs = await loadPackLibrary(PACKS_DIRECTORY);
const SELLER = { name: 'Synthetic Seller', panNumber: '000000000', address: 'Synthetic address' };
const BANK = {
  bankName: 'Synthetic Bank',
  accountName: 'Synthetic Seller',
  accountNumber: 'SYNTH-ACCOUNT-000',
  branch: 'Synthetic branch',
};
const INVOICING = { approved: true, seller: SELLER, bank: BANK, paymentDays: 15 };

const issued = {
  id: INVOICE,
  orgId: ORG,
  status: 'issued',
  number: 'AOS-2083/84-000001',
  totalMinor: 113_000,
  vatMinor: 13_000,
  creditedMinor: 0,
  receivedMinor: 0,
  paymentStatus: 'unpaid',
  vatRateBasisPoints: 1300,
  currency: 'NPR',
  seller: SELLER,
  buyer: { name: 'Synthetic Consultancy', panNumber: null, address: null },
};

/** The admin client's billing models, the admin audit log and the tenant audit copy. */
function fakeDatabase() {
  const platformAuditCreate = vi.fn().mockResolvedValue({ id: 'e1' });
  const tenantAuditCreate = vi.fn().mockResolvedValue({ id: 't1' });
  const transaction = {
    platformAuditEvent: { create: platformAuditCreate },
    platformInvoice: {
      findUnique: vi.fn().mockResolvedValue(issued),
      update: vi.fn().mockResolvedValue({ id: INVOICE }),
      create: vi.fn().mockResolvedValue({ id: INVOICE }),
    },
    platformPayment: { create: vi.fn().mockResolvedValue({ id: 'p1' }) },
    platformCreditNote: { create: vi.fn().mockResolvedValue({ id: 'c1' }) },
    platformInvoiceSeries: {
      findMany: vi.fn().mockResolvedValue([{ id: 's1', fiscalYearLabel: '2083/84' }]),
      update: vi.fn().mockResolvedValue({ nextNumber: 2 }),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockResolvedValue({ id: 's1' }),
    },
  };
  const admin = {
    ...transaction,
    $transaction: vi.fn((work: (tx: typeof transaction) => Promise<unknown>) => work(transaction)),
  };
  const db = {
    admin,
    adminAuth: {},
    tenant: {
      $transaction: vi.fn((work: (tx: unknown) => Promise<unknown>) =>
        work({ auditEvent: { create: tenantAuditCreate } }),
      ),
    },
    global: {},
    directory: {},
    ping: vi.fn(),
    disconnect: vi.fn(),
  } as unknown as Database;
  return { db, transaction, platformAuditCreate, tenantAuditCreate };
}

function appWith(
  db: Database,
  admin: AdminActor | null,
  library: PackLibrary = packs,
  invoicing = INVOICING,
) {
  return buildApp({
    env: { WEB_ORIGIN, ADMIN_ORIGIN, COOKIE_SECRET: 'x'.repeat(32), NODE_ENV: 'test' },
    logger: createLogger({ level: 'silent', pretty: false }),
    db,
    resolveSession: () => Promise.resolve(sessionOf(null)),
    resolveAdminSession: () => Promise.resolve(admin),
    routes: adminInvoiceRoutes({ clock: () => NOW, packs: library, invoicing }),
  });
}

const adminWith = (...roles: PlatformRole[]): AdminActor => ({ staffId: STAFF, roles });

async function post(admin: AdminActor | null, url: string, payload: object, db?: Database) {
  const fake = db ? null : fakeDatabase();
  const app = await appWith(db ?? (fake as { db: Database }).db, admin);
  return app.inject({ method: 'POST', url: `/api${url}`, headers: FROM_ADMIN, payload });
}

const payment = {
  amountMinor: 50_000,
  receivedOn: '2027-01-09',
  bankReference: 'SYNTH-REF-000',
  bankName: 'Synthetic Bank',
  reason: 'Bank statement line',
};

const changes = [
  { name: 'issue', url: `/admin/platform-invoices/${INVOICE}/issue`, body: { reason: 'Checked' } },
  {
    name: 'discard',
    url: `/admin/platform-invoices/${INVOICE}/discard`,
    body: { reason: 'Wrong' },
  },
  { name: 'record a payment', url: `/admin/platform-invoices/${INVOICE}/payments`, body: payment },
  {
    name: 'mark paid',
    url: `/admin/platform-invoices/${INVOICE}/mark-paid`,
    body: { reason: 'Paid' },
  },
  {
    name: 'issue a credit note',
    url: `/admin/platform-invoices/${INVOICE}/credit-notes`,
    body: { amountMinor: 1_000, reason: 'Overcharged' },
  },
  {
    name: 'draft',
    url: `/admin/tenants/${ORG}/platform-invoices`,
    body: {
      periodStart: '2027-01-01',
      periodEnd: '2027-01-31',
      planLine: true,
      lines: [],
      reason: 'Monthly',
    },
  },
  {
    name: 'start a fiscal year',
    url: '/admin/fiscal-years',
    body: { label: '2083/84', reason: 'New year' },
  },
];

describe('admin invoice routes', () => {
  it.each(changes)('refuses support to $name', async ({ url, body }) => {
    const { db, transaction } = fakeDatabase();
    const response = await post(adminWith('support'), url, body, db);
    expect(response.statusCode).toBe(403);
    expect(transaction.platformAuditEvent.create).not.toHaveBeenCalled();
  });

  it.each(changes)('refuses a pack editor to $name', async ({ url, body }) => {
    const response = await post(adminWith('pack_editor'), url, body);
    expect(response.statusCode).toBe(403);
  });

  it.each(changes)('refuses no session to $name', async ({ url, body }) => {
    const response = await post(null, url, body);
    expect(response.statusCode).toBe(401);
  });

  it.each(changes)('refuses to $name without a reason', async ({ url, body }) => {
    const withoutReason: Record<string, unknown> = { ...body };
    delete withoutReason.reason;
    const { db, transaction } = fakeDatabase();
    const response = await post(adminWith('finance'), url, withoutReason, db);
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(transaction.platformInvoice.update).not.toHaveBeenCalled();
  });

  it('lets finance record a payment, with the admin event and the tenant copy', async () => {
    const { db, platformAuditCreate, tenantAuditCreate } = fakeDatabase();
    const response = await post(adminWith('finance'), changes[2]?.url ?? '', payment, db);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ organisationId: ORG, invoiceId: INVOICE, paymentId: 'p1' });
    expect(platformAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'platform_payment.record',
        targetType: 'organisation',
        targetId: ORG,
        reason: 'Bank statement line',
      }) as unknown,
      select: { id: true },
    });
    expect(tenantAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orgId: ORG,
        action: 'platform_payment.record',
        resourceType: 'platform_payment',
        resourceId: 'p1',
      }) as unknown,
      select: { id: true },
    });
  });

  it('never echoes the bank reference when the payment is invalid', async () => {
    const response = await post(adminWith('finance'), changes[2]?.url ?? '', {
      ...payment,
      amountMinor: -1,
      bankReference: 'SYNTH-ECHO-CHECK',
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTH-ECHO-CHECK');
  });

  it('copies a credit note to the tenant log', async () => {
    const { db, tenantAuditCreate } = fakeDatabase();
    const response = await post(
      adminWith('platform_owner'),
      changes[4]?.url ?? '',
      changes[4]?.body ?? {},
      db,
    );
    expect(response.statusCode).toBe(200);
    expect(tenantAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'platform_credit_note.issue',
        resourceType: 'platform_credit_note',
        resourceId: 'c1',
      }) as unknown,
      select: { id: true },
    });
  });

  it('does not copy a discarded draft to the tenant log', async () => {
    const { db, transaction, tenantAuditCreate } = fakeDatabase();
    transaction.platformInvoice.findUnique.mockResolvedValue({ ...issued, status: 'draft' });
    const response = await post(
      adminWith('finance'),
      changes[1]?.url ?? '',
      { reason: 'Wrong' },
      db,
    );
    expect(response.statusCode).toBe(200);
    expect(tenantAuditCreate).not.toHaveBeenCalled();
  });

  it('answers a lost race as a conflict to retry, writing no audit event', async () => {
    const { db, transaction, platformAuditCreate } = fakeDatabase();
    transaction.platformInvoiceSeries.update.mockRejectedValue(
      Object.assign(new Error('write conflict'), { code: 'P2034' }),
    );
    const response = await post(
      adminWith('finance'),
      changes[4]?.url ?? '',
      changes[4]?.body ?? {},
      db,
    );
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'retry', message: 'concurrent_change' }] },
    });
    expect(platformAuditCreate).not.toHaveBeenCalled();
  });

  it('audits starting a fiscal year against the year', async () => {
    const { db, transaction, platformAuditCreate } = fakeDatabase();
    transaction.platformInvoiceSeries.findMany.mockResolvedValue([]);
    const response = await post(
      adminWith('finance'),
      '/admin/fiscal-years',
      changes[6]?.body ?? {},
      db,
    );
    expect(response.statusCode).toBe(200);
    expect(platformAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'fiscal_year.start',
        targetType: 'fiscal_year',
        targetId: '2083/84',
      }) as unknown,
      select: { id: true },
    });
  });

  it('does not let support read our invoices', async () => {
    const app = await appWith(fakeDatabase().db, adminWith('support'));
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/platform-invoices',
      headers: FROM_ADMIN,
    });
    expect(response.statusCode).toBe(403);
  });
});

describe('GET /admin/platform-vat', () => {
  const read = async (admin: AdminActor | null, library: PackLibrary = packs) => {
    const app = await appWith(fakeDatabase().db, admin, library);
    return app.inject({ method: 'GET', url: '/api/admin/platform-vat', headers: FROM_ADMIN });
  };
  const np = packs.countries.get('np');
  const figure = np?.figures.find((candidate) => candidate.code === VAT_RATE_FIGURE_CODE);

  it('refuses no session', async () => {
    expect((await read(null)).statusCode).toBe(401);
  });

  it.each<PlatformRole>(['support', 'pack_editor'])('refuses %s', async (role) => {
    expect((await read(adminWith(role))).json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it.each<PlatformRole>(['finance', 'platform_owner'])(
    'gives %s the rate and pack version our invoices are priced at, and nothing else',
    async (role) => {
      const response = await read(adminWith(role));
      expect(response.json()).toEqual({
        rateBasisPoints: figure?.value?.kind === 'rate' ? figure.value.basis_points : null,
        packCode: 'np',
        packVersion: np?.manifest.version,
      });
    },
  );

  it('says null when the pack has no settled rate, so the form can say so', async () => {
    if (!np) throw new Error('the np pack is loaded');
    const withoutRate: PackLibrary = {
      ...packs,
      countries: new Map([
        ...packs.countries,
        [
          'np',
          {
            ...np,
            figures: np.figures.filter((candidate) => candidate.code !== VAT_RATE_FIGURE_CODE),
          },
        ],
      ]),
    };
    const response = await read(adminWith('finance'), withoutRate);
    expect(response.json()).toMatchObject({ rateBasisPoints: null, packCode: 'np' });
  });
});

describe('GET /admin/platform-invoices', () => {
  const list = async (search: string, db: Database = fakeDatabase().db) => {
    const app = await appWith(db, adminWith('finance'));
    return app.inject({
      method: 'GET',
      url: `/api/admin/platform-invoices${search}`,
      headers: FROM_ADMIN,
    });
  };

  function withList() {
    const fake = fakeDatabase();
    const findMany = vi.fn().mockResolvedValue([]);
    Object.assign(fake.transaction.platformInvoice, { findMany });
    // Reads use the admin client itself, outside a transaction.
    const organisation = { findMany: vi.fn().mockResolvedValue([]) };
    Object.assign(fake.transaction, { organisation });
    Object.assign(fake.db.admin, { organisation });
    return { ...fake, findMany };
  }

  it.each(['unpaid', 'part_paid', 'paid'])(
    'lists issued invoices %s, never a draft',
    async (paymentStatus) => {
      const { db, findMany } = withList();
      const response = await list(`?paymentStatus=${paymentStatus}`, db);
      expect(response.statusCode).toBe(200);
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: 'issued', paymentStatus } }),
      );
    },
  );

  it('keeps the tenant filter beside the payment status', async () => {
    const { db, findMany } = withList();
    await list(`?organisationId=${ORG}&paymentStatus=unpaid`, db);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { orgId: ORG, status: 'issued', paymentStatus: 'unpaid' } }),
    );
  });

  it.each(['draft', 'discarded'])(
    'refuses a payment status with status %s, which has none',
    async (status) => {
      const { db, findMany } = withList();
      const response = await list(`?status=${status}&paymentStatus=unpaid`, db);
      expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
      expect(findMany).not.toHaveBeenCalled();
    },
  );

  it('refuses an unknown payment status without echoing it', async () => {
    const response = await list('?paymentStatus=SYNTH-ECHO-STATUS');
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTH-ECHO-STATUS');
  });
});

describe('before the accountant’s sign-off', () => {
  const notApproved = { ...INVOICING, approved: false };

  it.each([
    [`/admin/platform-invoices/${INVOICE}/issue`, { reason: 'Checked' }],
    [
      `/admin/platform-invoices/${INVOICE}/credit-notes`,
      { amountMinor: 1_000, reason: 'Overcharged' },
    ],
  ])('refuses POST %s with its own code, writing nothing', async (url, body) => {
    const { db, transaction, platformAuditCreate } = fakeDatabase();
    const app = await appWith(db, adminWith('finance'), packs, notApproved);
    const response = await app.inject({
      method: 'POST',
      url: `/api${url}`,
      headers: FROM_ADMIN,
      payload: body,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: { code: 'platform_invoicing_not_approved' } });
    expect(transaction.platformInvoiceSeries.update).not.toHaveBeenCalled();
    expect(platformAuditCreate).not.toHaveBeenCalled();
  });
});

describe('GET /admin/platform-invoices/:invoiceId', () => {
  const draftRow = {
    ...issued,
    status: 'draft',
    number: null,
    fiscalYearLabel: null,
    periodStart: new Date('2027-01-01T00:00:00.000Z'),
    periodEnd: new Date('2027-01-31T00:00:00.000Z'),
    subtotalMinor: 100_000,
    issuedAt: null,
    lines: [],
    vatPackCode: 'np',
    vatPackVersion: '1.0.0',
    seller: null,
    buyer: null,
    sellerBank: null,
    dueOn: null,
    paidAt: null,
    draftedByStaffId: STAFF,
    issuedByStaffId: null,
    paidByStaffId: null,
  };

  async function read(row: object, vatNumber: string | null) {
    const fake = fakeDatabase();
    Object.assign(fake.db.admin, {
      platformInvoice: { findUnique: vi.fn().mockResolvedValue(row) },
      organisation: { findUnique: vi.fn().mockResolvedValue({ name: 'Synthetic Consultancy' }) },
      organisationProfile: { findFirst: vi.fn().mockResolvedValue({ vatNumber }) },
      platformPayment: { findMany: vi.fn().mockResolvedValue([]) },
      platformCreditNote: { findMany: vi.fn().mockResolvedValue([]) },
    });
    const app = await appWith(fake.db, adminWith('finance'));
    return app.inject({
      method: 'GET',
      url: `/api/admin/platform-invoices/${INVOICE}`,
      headers: FROM_ADMIN,
    });
  }

  it('warns finance on a draft when the buyer has no PAN or VAT number', async () => {
    const response = await read(draftRow, null);
    expect(response.json()).toMatchObject({ issueWarnings: ['buyer_vat_number_missing'] });
  });

  it('gives no warning when the buyer has a VAT number', async () => {
    const response = await read(draftRow, 'SYNTH-VAT-000');
    expect(response.json()).toMatchObject({ issueWarnings: [] });
  });

  it('gives our bank details and the due date on an issued invoice, and no warning', async () => {
    const response = await read(
      {
        ...draftRow,
        status: 'issued',
        number: 'AOS-2083/84-000001',
        fiscalYearLabel: '2083/84',
        issuedAt: NOW,
        issuedByStaffId: STAFF,
        seller: SELLER,
        buyer: { name: 'Synthetic Consultancy', panNumber: null, address: null },
        sellerBank: BANK,
        dueOn: new Date('2027-01-25T00:00:00.000Z'),
      },
      null,
    );
    expect(response.json()).toMatchObject({
      sellerBank: BANK,
      dueOn: '2027-01-25',
      issueWarnings: [],
    });
  });
});
