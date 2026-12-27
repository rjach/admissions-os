import { fileURLToPath } from 'node:url';
import type { Figure, PackLibrary } from '@aos/shared/packs';
import { describe, expect, it } from 'vitest';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  ORG,
  RECORD,
  type Fake,
  supportInOrg,
} from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { feeRoutes } from './fees.routes';

const NOW = new Date('2026-12-07T10:00:00.000Z');
const TODAY = '2026-12-07';
const TOMORROW = '2026-12-08';
const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));
const packs = await loadPackLibrary(PACKS_DIRECTORY);
const routes = feeRoutes({ clock: () => NOW, packs });

const STUDENT = '111111111111111111111111';
const INVOICE = '222222222222222222222222';
const ITEM = '333333333333333333333333';
const OTHER_ITEM = '444444444444444444444444';
const RECEIPT = '555555555555555555555555';
const APPLICATION = '666666666666666666666666';
const SYNTHETIC_VAT_NUMBER = 'SYNTH-VAT-000';
/** A made-up rate for tests only. The real figure is added to the np pack after research. */
const SYNTHETIC_RATE_BPS = 1300;

/** The real packs with a synthetic `np.vat.standard_rate`, so VAT maths can be tested. */
const VAT_FIGURE_CODE = 'np.vat.standard_rate';

/** The repository packs with the np VAT figure replaced, or removed when `figure` is null. */
function packsWithVatFigure(figure: Figure | null): PackLibrary {
  const np = packs.countries.get('np');
  if (!np) throw new Error('np pack missing');
  const others = np.figures.filter((each) => each.code !== VAT_FIGURE_CODE);
  const countries = new Map(packs.countries);
  countries.set('np', { ...np, figures: figure ? [...others, figure] : others });
  return { ...packs, countries };
}

function packsWithVatRate(basisPoints: number): PackLibrary {
  return packsWithVatFigure({
    code: VAT_FIGURE_CODE,
    label_en: 'Synthetic VAT rate',
    value: { kind: 'rate', basis_points: basisPoints },
    source_ids: ['SYNTHETIC'],
    retrieved_on: '2026-12-07',
    confidence: 'L',
  });
}

const validInvoice = { studentId: STUDENT, lines: [{ scheduleItemId: ITEM }] };
const validReceipt = {
  amountMinor: 1_000_00,
  channel: 'esewa',
  paidOn: TODAY,
  bankReference: 'SYNTH-REF-000',
};
const validRemittance = {
  bank: 'Synthetic Bank',
  paidOn: TODAY,
  amountMinor: 5_000_00,
  currency: 'AUD',
  reference: 'SYNTH-REMIT-000',
};

describeRouteContracts(routes, [
  {
    name: 'GET /fees/vat-terms',
    method: 'GET',
    url: '/fees/vat-terms',
    action: 'fee.read',
  },
  {
    name: 'GET /fee-schedule',
    method: 'GET',
    url: '/fee-schedule',
    action: 'fee.read',
    invalid: { url: '/fee-schedule?status=SYNTH-STATUS', echo: 'SYNTH-STATUS' },
  },
  {
    name: 'GET /fee-schedule/publication',
    method: 'GET',
    url: '/fee-schedule/publication',
    action: 'fee.read',
  },
  {
    name: 'POST /fee-schedule',
    method: 'POST',
    url: '/fee-schedule',
    action: 'fee_schedule.manage',
    body: { name: 'Counselling', amountMinor: 0, vatApplies: false, refusalRefundBps: 0 },
    invalid: {
      body: {
        name: 'Counselling',
        amountMinor: 'SYNTH-AMT',
        vatApplies: false,
        refusalRefundBps: 0,
      },
      echo: 'SYNTH-AMT',
    },
  },
  {
    name: 'PATCH /fee-schedule/:scheduleItemId',
    method: 'PATCH',
    url: `/fee-schedule/${RECORD}`,
    action: 'fee_schedule.manage',
    body: { amountMinor: 100 },
    invalid: { body: { orgId: 'SYNTH-ORG-000' }, echo: 'SYNTH-ORG-000' },
    readsRecord: true,
  },
  {
    name: 'POST /fee-schedule/:scheduleItemId/archive',
    method: 'POST',
    url: `/fee-schedule/${RECORD}/archive`,
    action: 'fee_schedule.manage',
    invalid: { url: '/fee-schedule/SYNTH-ITEM/archive', echo: 'SYNTH-ITEM' },
    readsRecord: true,
  },
  {
    name: 'POST /fees/students/search',
    method: 'POST',
    url: '/fees/students/search',
    action: 'fee.read',
    body: { text: 'Synthetic' },
    invalid: { body: { text: 'Synthetic', orgId: 'SYNTH-ORG-000' }, echo: 'SYNTH-ORG-000' },
  },
  {
    name: 'GET /students/:studentId/fees',
    method: 'GET',
    url: `/students/${RECORD}/fees`,
    action: 'fee.read',
    invalid: { url: '/students/SYNTH-STUDENT/fees', echo: 'SYNTH-STUDENT' },
    readsRecord: true,
  },
  {
    name: 'GET /fees/owed-after-refusal',
    method: 'GET',
    url: '/fees/owed-after-refusal',
    action: 'fee.read',
    invalid: { url: '/fees/owed-after-refusal?limit=SYNTH-L', echo: 'SYNTH-L' },
  },
  {
    name: 'GET /invoices',
    method: 'GET',
    url: '/invoices',
    action: 'fee.read',
    invalid: { url: '/invoices?status=SYNTH-STATUS', echo: 'SYNTH-STATUS' },
  },
  {
    name: 'GET /invoices/:invoiceId',
    method: 'GET',
    url: `/invoices/${RECORD}`,
    action: 'fee.read',
    invalid: { url: '/invoices/SYNTH-INVOICE', echo: 'SYNTH-INVOICE' },
    readsRecord: true,
  },
  {
    name: 'POST /invoices',
    method: 'POST',
    url: '/invoices',
    action: 'invoice.issue',
    body: validInvoice,
    invalid: {
      body: { studentId: STUDENT, lines: [{ scheduleItemId: 'SYNTH-ITEM-ID' }] },
      echo: 'SYNTH-ITEM-ID',
    },
    readsRecord: true,
  },
  {
    name: 'POST /invoices/:invoiceId/void',
    method: 'POST',
    url: `/invoices/${RECORD}/void`,
    action: 'invoice.void',
    body: { reason: 'Issued in error' },
    invalid: { body: { reason: 'x', orgId: 'SYNTH-ORG-000' }, echo: 'SYNTH-ORG-000' },
    readsRecord: true,
  },
  {
    name: 'GET /receipts',
    method: 'GET',
    url: '/receipts',
    action: 'fee.read',
    invalid: { url: '/receipts?state=SYNTH-STATE', echo: 'SYNTH-STATE' },
  },
  {
    name: 'GET /receipts/:receiptId',
    method: 'GET',
    url: `/receipts/${RECORD}`,
    action: 'fee.read',
    invalid: { url: '/receipts/SYNTH-RECEIPT', echo: 'SYNTH-RECEIPT' },
    readsRecord: true,
  },
  {
    name: 'POST /invoices/:invoiceId/receipts',
    method: 'POST',
    url: `/invoices/${RECORD}/receipts`,
    action: 'receipt.record',
    body: validReceipt,
    invalid: {
      body: { ...validReceipt, channel: 'cash', bankReference: 'SYNTH-REF-ECHO' },
      echo: 'SYNTH-REF-ECHO',
    },
    readsRecord: true,
  },
  {
    name: 'POST /receipts/:receiptId/void',
    method: 'POST',
    url: `/receipts/${RECORD}/void`,
    action: 'receipt.void',
    body: { reason: 'Recorded twice' },
    invalid: { body: { reason: '', note: 'SYNTH-NOTE-000' }, echo: 'SYNTH-NOTE-000' },
    readsRecord: true,
  },
  {
    name: 'GET /refunds',
    method: 'GET',
    url: '/refunds',
    action: 'fee.read',
    invalid: { url: '/refunds?status=SYNTH-STATUS', echo: 'SYNTH-STATUS' },
  },
  {
    name: 'POST /students/:studentId/refunds',
    method: 'POST',
    url: `/students/${RECORD}/refunds`,
    action: 'refund.request',
    body: { amountMinor: 100, reasonCategory: 'visa_refused' },
    invalid: {
      body: { amountMinor: 100, reasonCategory: 'SYNTH-REASON' },
      echo: 'SYNTH-REASON',
    },
    readsRecord: true,
  },
  {
    name: 'POST /refunds/:refundId/decision',
    method: 'POST',
    url: `/refunds/${RECORD}/decision`,
    action: 'refund.decide',
    body: { decision: 'approved' },
    invalid: { body: { decision: 'SYNTH-DECISION' }, echo: 'SYNTH-DECISION' },
    readsRecord: true,
  },
  {
    name: 'POST /refunds/:refundId/payment',
    method: 'POST',
    url: `/refunds/${RECORD}/payment`,
    action: 'refund.record_payment',
    body: { paidOn: TODAY, channel: 'bank_transfer', reference: 'SYNTH-REF-000' },
    invalid: {
      body: { paidOn: 'SYNTH-DATE', channel: 'bank_transfer', reference: 'x' },
      echo: 'SYNTH-DATE',
    },
    readsRecord: true,
  },
  {
    name: 'GET /applications/:applicationId/remittances',
    method: 'GET',
    url: `/applications/${RECORD}/remittances`,
    action: 'remittance.read',
    invalid: { url: '/applications/SYNTH-APP/remittances', echo: 'SYNTH-APP' },
    readsRecord: true,
  },
  {
    name: 'POST /applications/:applicationId/remittances',
    method: 'POST',
    url: `/applications/${RECORD}/remittances`,
    action: 'remittance.record',
    body: validRemittance,
    invalid: { body: { ...validRemittance, currency: 'SYNTH-CUR' }, echo: 'SYNTH-CUR' },
    readsRecord: true,
  },
]);

type Role = Parameters<typeof actorAs>[0];
type Method = 'GET' | 'POST' | 'PATCH';

const send = (
  fake: Fake,
  role: Role,
  method: Method,
  url: string,
  body?: unknown,
  feeRouteList = routes,
) =>
  call(feeRouteList, fake, actorAs(role), { method, url, ...(body === undefined ? {} : { body }) });

/** The student, in scope, as fee records read it. */
function studentInScope(fake: Fake): void {
  fake.tenant.student?.findFirst?.mockResolvedValue({
    id: STUDENT,
    fullName: SYNTHETIC.studentName,
    branchId: BRANCH,
    counsellorMemberId: ME,
  });
  fake.tenant.student?.count?.mockResolvedValue(1);
  fake.tenant.student?.findMany?.mockResolvedValue([
    { id: STUDENT, fullName: SYNTHETIC.studentName },
  ]);
}

const scheduleItem = (overrides: Record<string, unknown> = {}) => ({
  id: ITEM,
  name: 'Application service',
  amountMinor: 25_000_00,
  vatApplies: true,
  refusalRefundBps: 5000,
  archivedAt: null,
  ...overrides,
});

function readyToIssue(fake: Fake, items = [scheduleItem()]): void {
  studentInScope(fake);
  fake.tenant.feeScheduleItem?.findMany?.mockResolvedValue(items);
  fake.tenant.numberSeries?.upsert?.mockResolvedValue({ next: 5 });
  fake.tenant.invoice?.create?.mockResolvedValue({ id: INVOICE });
}

function createdInvoice(fake: Fake): Record<string, unknown> {
  const call = fake.tenant.invoice?.create?.mock.calls[0]?.[0] as { data: Record<string, unknown> };
  return call.data;
}

const conflictIssues = (response: { json: () => unknown }) =>
  (response.json() as { error: { issues?: { path: string; message: string }[] } }).error.issues;

describe('POST /invoices', () => {
  it('issues with the schedule amount, the next number, the scope copy and no VAT without a VAT number', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake);
    const response = await send(fake, 'finance', 'POST', '/invoices', validInvoice);
    expect(response.json()).toEqual({ invoiceId: INVOICE, number: 'INV-000004' });
    expect(createdInvoice(fake)).toMatchObject({
      orgId: ORG,
      number: 'INV-000004',
      studentId: STUDENT,
      branchId: BRANCH,
      counsellorMemberId: ME,
      subtotalMinor: 25_000_00,
      vatMinor: 0,
      totalMinor: 25_000_00,
      receivedMinor: 0,
      paymentStatus: 'unpaid',
      vatNumber: null,
      vatRateBps: null,
    });
    expect(fake.tenant.feeAccount?.upsert).toHaveBeenCalledOnce();
    expect(auditActionsOf(fake.tenant)).toEqual(['invoice.issue']);
  });

  it('charges VAT at the pack rate, rounded half up per line, and stores the rate and pack version', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake, [
      scheduleItem({ amountMinor: 50 }),
      scheduleItem({ id: OTHER_ITEM, amountMinor: 1_000_00, vatApplies: false }),
    ]);
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
      vatNumber: SYNTHETIC_VAT_NUMBER,
    });
    const withRate = feeRoutes({ clock: () => NOW, packs: packsWithVatRate(SYNTHETIC_RATE_BPS) });
    await send(
      fake,
      'owner',
      'POST',
      '/invoices',
      { studentId: STUDENT, lines: [{ scheduleItemId: ITEM }, { scheduleItemId: OTHER_ITEM }] },
      withRate,
    );
    const npVersion = packs.countries.get('np')?.manifest.version;
    expect(createdInvoice(fake)).toMatchObject({
      lines: [
        { scheduleItemId: ITEM, amountMinor: 50, vatMinor: 7 },
        { scheduleItemId: OTHER_ITEM, amountMinor: 1_000_00, vatMinor: 0 },
      ],
      subtotalMinor: 1_000_50,
      vatMinor: 7,
      totalMinor: 1_000_57,
      vatNumber: SYNTHETIC_VAT_NUMBER,
      vatRateBps: SYNTHETIC_RATE_BPS,
      vatPackCode: 'np',
      vatPackVersion: npVersion,
    });
  });

  it('refuses VAT when the pack has no np.vat.standard_rate, with vat_rate_unavailable', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake);
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
      vatNumber: SYNTHETIC_VAT_NUMBER,
    });
    const withoutRate = feeRoutes({ clock: () => NOW, packs: packsWithVatFigure(null) });
    const response = await send(fake, 'owner', 'POST', '/invoices', validInvoice, withoutRate);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(conflictIssues(response)).toContainEqual({
      path: 'vat',
      message: 'vat_rate_unavailable',
    });
    expect(fake.tenant.invoice?.create).not.toHaveBeenCalled();
  });

  it('refuses VAT when the pack figure is not a settled rate', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake);
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
      vatNumber: SYNTHETIC_VAT_NUMBER,
    });
    const disputed = feeRoutes({
      clock: () => NOW,
      packs: packsWithVatFigure({
        code: VAT_FIGURE_CODE,
        label_en: 'Synthetic disputed rate',
        value: null,
        candidates: [{ kind: 'rate', basis_points: SYNTHETIC_RATE_BPS }],
        source_ids: ['SYNTHETIC'],
        retrieved_on: '2026-12-07',
        confidence: 'L',
      }),
    });
    const response = await send(fake, 'owner', 'POST', '/invoices', validInvoice, disputed);
    expect(conflictIssues(response)).toContainEqual({
      path: 'vat',
      message: 'vat_rate_unavailable',
    });
  });

  it('needs no rate when the organisation has a VAT number but no line carries VAT', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake, [scheduleItem({ vatApplies: false })]);
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
      vatNumber: SYNTHETIC_VAT_NUMBER,
    });
    const response = await send(fake, 'owner', 'POST', '/invoices', validInvoice);
    expect(response.statusCode).toBe(200);
    expect(createdInvoice(fake)).toMatchObject({
      vatNumber: SYNTHETIC_VAT_NUMBER,
      vatRateBps: null,
    });
  });

  it('refuses an archived schedule item', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake, [scheduleItem({ archivedAt: NOW })]);
    const response = await send(fake, 'owner', 'POST', '/invoices', validInvoice);
    expect(conflictIssues(response)).toEqual([
      { path: 'schedule_item', message: 'schedule_item_archived' },
    ]);
  });

  it('answers not_found for a schedule item it cannot load', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake, []);
    const response = await send(fake, 'owner', 'POST', '/invoices', validInvoice);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  const override = {
    studentId: STUDENT,
    lines: [{ scheduleItemId: ITEM, amountMinor: 20_000_00, overrideReason: 'Sibling discount' }],
  };

  it('refuses an override from finance, which lacks fee.override', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake);
    const response = await send(fake, 'finance', 'POST', '/invoices', override);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(fake.tenant.invoice?.create).not.toHaveBeenCalled();
  });

  it('refuses an override without a reason', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake);
    const response = await send(fake, 'owner', 'POST', '/invoices', {
      studentId: STUDENT,
      lines: [{ scheduleItemId: ITEM, amountMinor: 20_000_00 }],
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });

  it('stores an override with its reason and audits it, for a branch manager', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake);
    await send(fake, 'branch_manager', 'POST', '/invoices', override);
    expect(createdInvoice(fake)).toMatchObject({
      lines: [{ amountMinor: 20_000_00, overrideReason: 'Sibling discount' }],
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['invoice.fee_override', 'invoice.issue']);
  });

  it('treats the schedule amount sent back as no override, so finance may send it', async () => {
    const fake = fakeWithMember();
    readyToIssue(fake);
    const response = await send(fake, 'finance', 'POST', '/invoices', {
      studentId: STUDENT,
      lines: [{ scheduleItemId: ITEM, amountMinor: 25_000_00 }],
    });
    expect(response.statusCode).toBe(200);
    expect(createdInvoice(fake)).toMatchObject({ lines: [{ overrideReason: null }] });
  });

  it.each(['P2034', 'P2002'])(
    'answers a retryable conflict, not an internal error, when another writer wins (%s)',
    async (code) => {
      const fake = fakeWithMember();
      readyToIssue(fake);
      fake.tenant.numberSeries?.upsert?.mockRejectedValue(
        Object.assign(new Error('Synthetic write conflict in number_series'), { code }),
      );
      const response = await send(fake, 'finance', 'POST', '/invoices', validInvoice);
      expect(response.statusCode).toBe(409);
      expect(conflictIssues(response)).toEqual([{ path: 'retry', message: 'concurrent_change' }]);
      expect(response.body).not.toContain('number_series');
      expect(auditActionsOf(fake.tenant)).toEqual([]);
    },
  );
});

function invoiceState(fake: Fake, state: Record<string, unknown>): void {
  studentInScope(fake);
  fake.tenant.invoice?.findUnique?.mockResolvedValue({ id: INVOICE, studentId: STUDENT });
  fake.tenant.invoice?.findUniqueOrThrow?.mockResolvedValue({
    id: INVOICE,
    number: 'INV-000001',
    studentId: STUDENT,
    branchId: BRANCH,
    counsellorMemberId: ME,
    totalMinor: 10_000,
    receivedMinor: 0,
    paymentStatus: 'unpaid',
    ...state,
  });
}

describe('POST /invoices/:invoiceId/void', () => {
  const url = `/invoices/${INVOICE}/void`;
  const body = { reason: 'Issued in error' };

  it('voids an invoice without receipts and keeps its number', async () => {
    const fake = fakeWithMember();
    invoiceState(fake, {});
    const response = await send(fake, 'finance', 'POST', url, body);
    expect(response.json()).toEqual({ invoiceId: INVOICE, number: 'INV-000001' });
    expect(fake.tenant.invoice?.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paymentStatus: 'void',
          voidReason: 'Issued in error',
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['invoice.void']);
  });

  it('refuses while live receipts exist', async () => {
    const fake = fakeWithMember();
    invoiceState(fake, { receivedMinor: 1 });
    const response = await send(fake, 'owner', 'POST', url, body);
    expect(conflictIssues(response)).toEqual([
      { path: 'invoice', message: 'invoice_has_receipts' },
    ]);
    expect(fake.tenant.invoice?.update).not.toHaveBeenCalled();
  });

  it('refuses an invoice already void', async () => {
    const fake = fakeWithMember();
    invoiceState(fake, { paymentStatus: 'void' });
    const response = await send(fake, 'owner', 'POST', url, body);
    expect(conflictIssues(response)).toEqual([{ path: 'invoice', message: 'invoice_void' }]);
  });

  it('answers not_found for an invoice whose student is outside the person’s branches', async () => {
    const fake = fakeWithMember();
    invoiceState(fake, {});
    fake.tenant.student?.count?.mockResolvedValue(0);
    const response = await send(fake, 'finance', 'POST', url, body);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.tenant.student?.count).toHaveBeenCalledWith({
      where: { AND: [{ id: STUDENT }, { branchId: { in: [BRANCH] } }] },
    });
  });
});

describe('POST /invoices/:invoiceId/receipts', () => {
  const url = `/invoices/${INVOICE}/receipts`;

  function ready(fake: Fake, state: Record<string, unknown> = {}): void {
    invoiceState(fake, state);
    fake.tenant.numberSeries?.upsert?.mockResolvedValue({ next: 2 });
    fake.tenant.receipt?.create?.mockResolvedValue({ id: RECEIPT });
  }

  it('records the whole outstanding amount, numbers it and marks the invoice paid', async () => {
    const fake = fakeWithMember();
    ready(fake, { receivedMinor: 4_000 });
    const response = await send(fake, 'branch_manager', 'POST', url, {
      ...validReceipt,
      amountMinor: 6_000,
    });
    expect(response.json()).toEqual({ receiptId: RECEIPT, number: 'RCT-000001' });
    expect(fake.tenant.receipt?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          number: 'RCT-000001',
          invoiceNumber: 'INV-000001',
          state: 'live',
          branchId: BRANCH,
        }) as unknown,
      }),
    );
    expect(fake.tenant.invoice?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { receivedMinor: 10_000, paymentStatus: 'paid' } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['receipt.record']);
  });

  it('records part of it as part paid', async () => {
    const fake = fakeWithMember();
    ready(fake);
    await send(fake, 'finance', 'POST', url, { ...validReceipt, amountMinor: 1 });
    expect(fake.tenant.invoice?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { receivedMinor: 1, paymentStatus: 'part_paid' } }),
    );
  });

  it('refuses one paisa more than is outstanding', async () => {
    const fake = fakeWithMember();
    ready(fake, { receivedMinor: 4_000 });
    const response = await send(fake, 'finance', 'POST', url, {
      ...validReceipt,
      amountMinor: 6_001,
    });
    expect(conflictIssues(response)).toEqual([
      { path: 'body.amountMinor', message: 'exceeds_outstanding' },
    ]);
    expect(fake.tenant.receipt?.create).not.toHaveBeenCalled();
  });

  it('refuses a receipt on a void invoice', async () => {
    const fake = fakeWithMember();
    ready(fake, { paymentStatus: 'void' });
    const response = await send(fake, 'finance', 'POST', url, validReceipt);
    expect(conflictIssues(response)).toEqual([{ path: 'invoice', message: 'invoice_void' }]);
  });

  it('refuses a payment date in the future and accepts today', async () => {
    const fake = fakeWithMember();
    ready(fake);
    const future = await send(fake, 'finance', 'POST', url, { ...validReceipt, paidOn: TOMORROW });
    expect(future.json()).toMatchObject({ error: { code: 'invalid_input' } });
    const today = await send(fake, 'finance', 'POST', url, {
      ...validReceipt,
      amountMinor: 1,
      paidOn: TODAY,
    });
    expect(today.statusCode).toBe(200);
  });
});

/** Live receipts and committed refunds for the coverage checks, the student's first. */
function sums(fake: Fake, received: number[], committed: number[]): void {
  for (const amount of received) {
    fake.tenant.receipt?.aggregate?.mockResolvedValueOnce({ _sum: { amountMinor: amount } });
  }
  for (const amount of committed) {
    fake.tenant.refund?.aggregate?.mockResolvedValueOnce({ _sum: { amountMinor: amount } });
  }
}

describe('POST /receipts/:receiptId/void', () => {
  const url = `/receipts/${RECEIPT}/void`;
  const body = { reason: 'Recorded twice' };

  function ready(fake: Fake, state: Record<string, unknown> = {}): void {
    studentInScope(fake);
    fake.tenant.receipt?.findUnique?.mockResolvedValue({ id: RECEIPT, studentId: STUDENT });
    fake.tenant.receipt?.findUniqueOrThrow?.mockResolvedValue({
      id: RECEIPT,
      number: 'RCT-000001',
      invoiceId: INVOICE,
      amountMinor: 4_000,
      state: 'live',
      ...state,
    });
    fake.tenant.invoice?.findUniqueOrThrow?.mockResolvedValue({
      id: INVOICE,
      totalMinor: 10_000,
      receivedMinor: 10_000,
    });
  }

  it('voids it and takes the amount off the invoice', async () => {
    const fake = fakeWithMember();
    ready(fake);
    fake.tenant.receipt?.aggregate?.mockResolvedValue({ _sum: { amountMinor: 10_000 } });
    fake.tenant.refund?.aggregate?.mockResolvedValue({ _sum: { amountMinor: 6_000 } });
    const response = await send(fake, 'finance', 'POST', url, body);
    expect(response.json()).toEqual({ receiptId: RECEIPT, number: 'RCT-000001' });
    expect(fake.tenant.invoice?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { receivedMinor: 6_000, paymentStatus: 'part_paid' } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['receipt.void']);
  });

  it('refuses when refunds requested or paid would exceed what is left', async () => {
    const fake = fakeWithMember();
    ready(fake);
    sums(fake, [10_000, 10_000], [6_001, 0]);
    const response = await send(fake, 'owner', 'POST', url, body);
    expect(conflictIssues(response)).toEqual([
      { path: 'receipt', message: 'refunds_exceed_received' },
    ]);
    expect(fake.tenant.receipt?.update).not.toHaveBeenCalled();
  });

  it('refuses a receipt already void', async () => {
    const fake = fakeWithMember();
    ready(fake, { state: 'void' });
    const response = await send(fake, 'owner', 'POST', url, body);
    expect(conflictIssues(response)).toEqual([{ path: 'receipt', message: 'receipt_void' }]);
  });
});

describe('refunds', () => {
  const requestUrl = `/students/${STUDENT}/refunds`;

  it('requests up to what was received less refunds not declined, exactly', async () => {
    const fake = fakeWithMember();
    studentInScope(fake);
    sums(fake, [10_000], [4_000]);
    fake.tenant.refund?.create?.mockResolvedValue({ id: RECORD });
    const response = await send(fake, 'finance', 'POST', requestUrl, {
      amountMinor: 6_000,
      reasonCategory: 'visa_refused',
    });
    expect(response.json()).toEqual({ refundId: RECORD });
    expect(fake.tenant.refund?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'requested',
          branchId: BRANCH,
          invoiceId: null,
        }) as unknown,
      }),
    );
    expect(fake.tenant.feeAccount?.upsert).toHaveBeenCalledOnce();
    expect(auditActionsOf(fake.tenant)).toEqual(['refund.request']);
  });

  it('refuses one paisa more', async () => {
    const fake = fakeWithMember();
    studentInScope(fake);
    sums(fake, [10_000], [4_000]);
    const response = await send(fake, 'finance', 'POST', requestUrl, {
      amountMinor: 6_001,
      reasonCategory: 'overpayment',
    });
    expect(conflictIssues(response)).toEqual([
      { path: 'body.amountMinor', message: 'exceeds_refundable' },
    ]);
  });

  it('caps a refund against one invoice by that invoice too', async () => {
    const fake = fakeWithMember();
    studentInScope(fake);
    fake.tenant.invoice?.findFirst?.mockResolvedValue({ id: INVOICE, number: 'INV-000001' });
    sums(fake, [10_000, 2_000], [0, 0]);
    const response = await send(fake, 'branch_manager', 'POST', requestUrl, {
      invoiceId: INVOICE,
      amountMinor: 3_000,
      reasonCategory: 'service_not_provided',
    });
    expect(conflictIssues(response)).toEqual([
      { path: 'body.amountMinor', message: 'exceeds_refundable' },
    ]);
  });

  it('answers not_found for an invoice that is not this student’s', async () => {
    const fake = fakeWithMember();
    studentInScope(fake);
    const response = await send(fake, 'owner', 'POST', requestUrl, {
      invoiceId: INVOICE,
      amountMinor: 1,
      reasonCategory: 'visa_refused',
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.tenant.invoice?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: INVOICE, studentId: STUDENT } }),
    );
  });

  function refundAt(fake: Fake, status: string): void {
    studentInScope(fake);
    fake.tenant.refund?.findUnique?.mockResolvedValue({ id: RECORD, studentId: STUDENT });
    fake.tenant.refund?.findUniqueOrThrow?.mockResolvedValue({ status });
  }

  it('lets the owner approve a requested refund, own request included', async () => {
    const fake = fakeWithMember();
    refundAt(fake, 'requested');
    const response = await send(fake, 'owner', 'POST', `/refunds/${RECORD}/decision`, {
      decision: 'approved',
    });
    expect(response.json()).toEqual({ refundId: RECORD });
    expect(fake.tenant.refund?.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'approved', decidedByMemberId: ME }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['refund.decide']);
  });

  it.each(['approved', 'declined', 'paid'])('refuses a decision on a refund %s', async (status) => {
    const fake = fakeWithMember();
    refundAt(fake, status);
    const response = await send(fake, 'owner', 'POST', `/refunds/${RECORD}/decision`, {
      decision: 'declined',
      note: 'Synthetic note',
    });
    expect(conflictIssues(response)).toEqual([{ path: 'refund_status', message: status }]);
  });

  it('records the payment of an approved refund, by finance', async () => {
    const fake = fakeWithMember();
    refundAt(fake, 'approved');
    const response = await send(fake, 'finance', 'POST', `/refunds/${RECORD}/payment`, {
      paidOn: TODAY,
      channel: 'connect_ips',
      reference: 'SYNTH-REF-001',
    });
    expect(response.json()).toEqual({ refundId: RECORD });
    expect(fake.tenant.refund?.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'paid', channel: 'connect_ips' }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['refund.record_payment']);
  });

  it('refuses to pay a refund still requested', async () => {
    const fake = fakeWithMember();
    refundAt(fake, 'requested');
    const response = await send(fake, 'owner', 'POST', `/refunds/${RECORD}/payment`, {
      paidOn: TODAY,
      channel: 'connect_ips',
      reference: 'SYNTH-REF-001',
    });
    expect(conflictIssues(response)).toEqual([{ path: 'refund_status', message: 'requested' }]);
  });

  it('lists refunds with the moves the person may make', async () => {
    const fake = fakeWithMember();
    studentInScope(fake);
    fake.tenant.refund?.findMany?.mockResolvedValue([
      {
        id: RECORD,
        studentId: STUDENT,
        invoiceId: null,
        invoiceNumber: null,
        amountMinor: 100,
        reasonCategory: 'visa_refused',
        note: null,
        status: 'approved',
        requestedByMemberId: ME,
        requestedAt: NOW,
        decidedByMemberId: ME,
        decidedAt: NOW,
        decisionNote: null,
        paidOn: null,
        channel: null,
        reference: null,
        branchId: BRANCH,
      },
    ]);
    const response = await send(fake, 'finance', 'GET', '/refunds?status=approved');
    const item = response.json<{ items: Record<string, unknown>[] }>().items[0];
    expect(item).toMatchObject({ status: 'approved', nextStatuses: ['paid'] });
    expect(item).not.toHaveProperty('branchId');
  });
});

describe('fee scope', () => {
  it.each<[Role, Record<string, unknown>]>([
    ['owner', {}],
    ['finance', { branchId: { in: [BRANCH] } }],
    ['branch_manager', { branchId: { in: [BRANCH] } }],
    ['counsellor', { counsellorMemberId: ME }],
  ])('limits the invoice list for a %s', async (role, scope) => {
    const fake = fakeWithMember();
    await send(fake, role, 'GET', '/invoices?status=unpaid');
    expect(fake.tenant.invoice?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [scope, { paymentStatus: 'unpaid' }, {}] } }),
    );
  });

  it.each<[Role, Record<string, unknown>]>([
    ['finance', { branchId: { in: [BRANCH] } }],
    ['counsellor', { counsellorMemberId: ME }],
  ])('loads a student’s fees only inside the %s’s scope', async (role, scope) => {
    const fake = fakeWithMember();
    await send(fake, role, 'GET', `/students/${STUDENT}/fees`);
    expect(fake.tenant.student?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [{ id: STUDENT }, scope] } }),
    );
  });

  it('gives finance the student’s name only, never other student fields', async () => {
    const fake = fakeWithMember();
    studentInScope(fake);
    fake.tenant.invoice?.aggregate?.mockResolvedValue({
      _sum: { totalMinor: null, receivedMinor: null },
    });
    fake.tenant.refund?.aggregate?.mockResolvedValue({ _sum: { amountMinor: null } });
    const response = await send(fake, 'finance', 'GET', `/students/${STUDENT}/fees`);
    expect(response.json()).toMatchObject({
      student: { id: STUDENT, fullName: SYNTHETIC.studentName },
    });
    const select = (
      fake.tenant.student?.findFirst?.mock.calls[0]?.[0] as { select: Record<string, boolean> }
    ).select;
    expect(Object.keys(select).sort()).toEqual([
      'branchId',
      'counsellorMemberId',
      'fullName',
      'id',
    ]);
  });

  it('searches students by escaped name inside the person’s fee scope', async () => {
    const fake = fakeWithMember();
    fake.tenant.student?.findMany?.mockResolvedValue([
      { id: STUDENT, fullName: SYNTHETIC.studentName },
    ]);
    const response = await send(fake, 'finance', 'POST', '/fees/students/search', {
      text: 'Zero.*(',
    });
    expect(response.json()).toEqual({ items: [{ id: STUDENT, fullName: SYNTHETIC.studentName }] });
    expect(fake.tenant.student?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { branchId: { in: [BRANCH] } },
            { fullName: { contains: String.raw`Zero\.\*\(`, mode: 'insensitive' } },
          ],
        },
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['fee.student_search']);
  });
});

describe('GET /students/:studentId/fees', () => {
  function ready(fake: Fake, refusedCases: number): void {
    studentInScope(fake);
    fake.tenant.invoice?.findMany?.mockResolvedValue([
      {
        id: INVOICE,
        number: 'INV-000001',
        studentId: STUDENT,
        issuedAt: NOW,
        totalMinor: 10_000,
        receivedMinor: 10_000,
        paymentStatus: 'paid',
        lines: [
          {
            scheduleItemId: ITEM,
            name: 'Application service',
            amountMinor: 10_000,
            vatMinor: 0,
            refusalRefundBps: 5000,
            overrideReason: null,
          },
        ],
      },
    ]);
    fake.tenant.invoice?.aggregate?.mockResolvedValue({
      _sum: { totalMinor: 10_000, receivedMinor: 10_000 },
    });
    fake.tenant.refund?.aggregate?.mockResolvedValue({ _sum: { amountMinor: 1_000 } });
    fake.tenant.visaCase?.count?.mockResolvedValue(refusedCases);
  }

  it('shows the refund owed after a refusal: half of 10,000 less 1,000 paid', async () => {
    const fake = fakeWithMember();
    ready(fake, 1);
    const response = await send(fake, 'counsellor', 'GET', `/students/${STUDENT}/fees`);
    expect(response.json()).toMatchObject({
      totals: {
        invoicedMinor: 10_000,
        receivedMinor: 10_000,
        outstandingMinor: 0,
        refundsPaidMinor: 1_000,
      },
      refusalRefund: { owedMinor: 4_000 },
      truncated: false,
      invoices: [{ number: 'INV-000001', lines: [{ totalMinor: 10_000 }] }],
    });
  });

  it('shows no refusal refund without a refused case', async () => {
    const fake = fakeWithMember();
    ready(fake, 0);
    const response = await send(fake, 'finance', 'GET', `/students/${STUDENT}/fees`);
    expect(response.json()).toMatchObject({ refusalRefund: null });
  });

  it('names each application by provider, course and intake, with its NOC state, and nothing more', async () => {
    const fake = fakeWithMember();
    ready(fake, 0);
    const provider = '888888888888888888888888';
    fake.tenant.application?.findMany?.mockResolvedValue([
      {
        id: '999999999999999999999991',
        providerId: provider,
        courseName: 'Bachelor of Synthetic Studies',
        intake: '2027-02',
        nocStatus: 'issued',
      },
      {
        id: '999999999999999999999990',
        providerId: provider,
        courseName: 'Diploma of Synthetic Studies',
        intake: '2026-07',
        nocStatus: null,
      },
    ]);
    fake.tenant.provider?.findMany?.mockResolvedValue([
      { id: provider, name: 'Synthetic University' },
    ]);
    const response = await send(fake, 'finance', 'GET', `/students/${STUDENT}/fees`);
    expect(response.json<{ applications: unknown[] }>().applications).toEqual([
      {
        id: '999999999999999999999991',
        providerName: 'Synthetic University',
        courseName: 'Bachelor of Synthetic Studies',
        intake: '2027-02',
        nocIssued: true,
      },
      {
        id: '999999999999999999999990',
        providerName: 'Synthetic University',
        courseName: 'Diploma of Synthetic Studies',
        intake: '2026-07',
        nocIssued: false,
      },
    ]);
  });
});

describe('GET /fees/owed-after-refusal', () => {
  it('lists students with a refused case and money owed, leaving out those owed nothing', async () => {
    const fake = fakeWithMember();
    const other = '777777777777777777777777';
    fake.tenant.visaCase?.findMany?.mockResolvedValue([
      { studentId: STUDENT },
      { studentId: other },
    ]);
    fake.tenant.invoice?.findMany?.mockResolvedValue([
      {
        studentId: STUDENT,
        totalMinor: 10_000,
        receivedMinor: 10_000,
        lines: [{ amountMinor: 10_000, vatMinor: 0, refusalRefundBps: 10_000 }],
      },
      {
        studentId: other,
        totalMinor: 10_000,
        receivedMinor: 10_000,
        lines: [{ amountMinor: 10_000, vatMinor: 0, refusalRefundBps: 0 }],
      },
    ]);
    fake.tenant.refund?.groupBy?.mockResolvedValue([
      { studentId: STUDENT, _sum: { amountMinor: 2_500 } },
    ]);
    fake.tenant.student?.findMany?.mockResolvedValue([
      { id: STUDENT, fullName: SYNTHETIC.studentName },
      { id: other, fullName: 'Synthetic Student One' },
    ]);
    const response = await send(fake, 'finance', 'GET', '/fees/owed-after-refusal');
    expect(response.json()).toEqual({
      items: [
        {
          student: { id: STUDENT, fullName: SYNTHETIC.studentName },
          owedMinor: 7_500,
          currency: 'NPR',
        },
      ],
      nextCursor: null,
    });
    expect(fake.tenant.visaCase?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ branchId: { in: [BRANCH] } }, { stage: 'refused' }, {}] },
        orderBy: { studentId: 'desc' },
      }),
    );
  });
});

describe('detail views', () => {
  it('returns an invoice for printing with the issuer and only the output fields', async () => {
    const fake = fakeWithMember();
    studentInScope(fake);
    fake.tenant.invoice?.findUnique?.mockResolvedValue({ id: INVOICE, studentId: STUDENT });
    fake.tenant.invoice?.findUniqueOrThrow?.mockResolvedValue({
      id: INVOICE,
      number: 'INV-000001',
      studentId: STUDENT,
      issuedAt: NOW,
      totalMinor: 113,
      receivedMinor: 0,
      paymentStatus: 'unpaid',
      branchId: BRANCH,
      lines: [
        {
          scheduleItemId: ITEM,
          name: 'Application service',
          amountMinor: 100,
          vatMinor: 13,
          refusalRefundBps: 0,
          overrideReason: null,
        },
      ],
      subtotalMinor: 100,
      vatMinor: 13,
      vatNumber: SYNTHETIC_VAT_NUMBER,
      vatRateBps: SYNTHETIC_RATE_BPS,
      vatPackCode: 'np',
      vatPackVersion: '0.1.0',
      issuedByMemberId: ME,
      voidedAt: null,
      voidReason: null,
      voidedByMemberId: null,
      counsellorMemberId: ME,
      orgId: ORG,
    });
    fake.directory.organisation.findUnique?.mockResolvedValue({ name: 'Synthetic Consultancy' });
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
      legalName: 'Synthetic Consultancy Pvt Ltd',
      licenceNumber: 'SYNTHETIC-LIC-000',
    });
    fake.tenant.branch?.findUnique?.mockResolvedValue({ id: BRANCH, name: 'Main' });
    const response = await send(fake, 'finance', 'GET', `/invoices/${INVOICE}`);
    const body = response.json<Record<string, unknown>>();
    expect(Object.keys(body).sort()).toEqual(
      [
        'currency',
        'id',
        'issuedAt',
        'issuedBy',
        'issuer',
        'lines',
        'number',
        'outstandingMinor',
        'paymentStatus',
        'receipts',
        'receivedMinor',
        'student',
        'subtotalMinor',
        'totalMinor',
        'vat',
        'vatMinor',
        'void',
      ].sort(),
    );
    expect(body).toMatchObject({
      student: { id: STUDENT, fullName: SYNTHETIC.studentName },
      issuer: {
        name: 'Synthetic Consultancy',
        legalName: 'Synthetic Consultancy Pvt Ltd',
        licenceNumber: 'SYNTHETIC-LIC-000',
        vatNumber: SYNTHETIC_VAT_NUMBER,
        branch: { id: BRANCH, name: 'Main' },
      },
      vat: { rateBasisPoints: SYNTHETIC_RATE_BPS, packCode: 'np', packVersion: '0.1.0' },
      outstandingMinor: 113,
    });
    expect(body.student).toEqual({ id: STUDENT, fullName: SYNTHETIC.studentName });
  });

  it('returns a receipt for printing with the invoice’s VAT number', async () => {
    const fake = fakeWithMember();
    studentInScope(fake);
    fake.tenant.receipt?.findUnique?.mockResolvedValue({ id: RECEIPT, studentId: STUDENT });
    fake.tenant.receipt?.findUniqueOrThrow?.mockResolvedValue({
      id: RECEIPT,
      number: 'RCT-000001',
      invoiceId: INVOICE,
      invoiceNumber: 'INV-000001',
      studentId: STUDENT,
      amountMinor: 113,
      channel: 'khalti',
      paidOn: TODAY,
      state: 'live',
      recordedAt: NOW,
      branchId: BRANCH,
      bankReference: 'SYNTH-REF-000',
      recordedByMemberId: ME,
      voidedAt: null,
      voidReason: null,
      voidedByMemberId: null,
    });
    fake.tenant.invoice?.findUniqueOrThrow?.mockResolvedValue({ vatNumber: null });
    fake.directory.organisation.findUnique?.mockResolvedValue({ name: 'Synthetic Consultancy' });
    fake.tenant.branch?.findUnique?.mockResolvedValue({ id: BRANCH, name: 'Main' });
    const response = await send(fake, 'counsellor', 'GET', `/receipts/${RECEIPT}`);
    expect(response.json()).toMatchObject({
      number: 'RCT-000001',
      invoiceNumber: 'INV-000001',
      bankReference: 'SYNTH-REF-000',
      issuer: { vatNumber: null, legalName: null },
      void: null,
    });
    expect(response.json()).not.toHaveProperty('branchId');
  });
});

describe('schedule', () => {
  it('creates an item in NPR and audits it', async () => {
    const fake = fakeWithMember();
    fake.tenant.feeScheduleItem?.create?.mockResolvedValue({ id: ITEM });
    const response = await send(fake, 'finance', 'POST', '/fee-schedule', {
      name: 'Application service',
      amountMinor: 25_000_00,
      vatApplies: true,
      refusalRefundBps: 5000,
    });
    expect(response.json()).toEqual({ scheduleItemId: ITEM });
    expect(fake.tenant.feeScheduleItem?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          currency: 'NPR',
          createdByMemberId: ME,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['fee_schedule.create']);
  });

  it.each<[number, boolean]>([
    [10_000, true],
    [10_001, false],
    [-1, false],
  ])('a refund share of %i basis points is valid: %s', async (refusalRefundBps, valid) => {
    const fake = fakeWithMember();
    fake.tenant.feeScheduleItem?.create?.mockResolvedValue({ id: ITEM });
    const response = await send(fake, 'owner', 'POST', '/fee-schedule', {
      name: 'Synthetic',
      amountMinor: 0,
      vatApplies: false,
      refusalRefundBps,
    });
    expect(response.statusCode === 200).toBe(valid);
  });

  it.each<[string, Method, string, unknown, string]>([
    ['change', 'PATCH', `/fee-schedule/${ITEM}`, { amountMinor: 1 }, 'fee_schedule.update'],
    ['archive', 'POST', `/fee-schedule/${ITEM}/archive`, undefined, 'fee_schedule.archive'],
  ])(
    'refuses to %s an archived item, and audits a live one',
    async (_verb, method, url, body, audit) => {
      const archived = fakeWithMember();
      archived.tenant.feeScheduleItem?.findUnique?.mockResolvedValue({ id: ITEM, archivedAt: NOW });
      const refused = await send(archived, 'owner', method, url, body);
      expect(conflictIssues(refused)).toEqual([
        { path: 'schedule_item', message: 'schedule_item_archived' },
      ]);

      const live = fakeWithMember();
      live.tenant.feeScheduleItem?.findUnique?.mockResolvedValue({ id: ITEM, archivedAt: null });
      await send(live, 'owner', method, url, body);
      expect(auditActionsOf(live.tenant)).toEqual([audit]);
    },
  );

  it('writes a plain-text copy of the active schedule, with VAT only for a VAT-registered organisation', async () => {
    const fake = fakeWithMember();
    fake.directory.organisation.findUnique?.mockResolvedValue({ name: 'Synthetic Consultancy' });
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
      legalName: 'Synthetic Consultancy Pvt Ltd',
      vatNumber: SYNTHETIC_VAT_NUMBER,
    });
    fake.tenant.feeScheduleItem?.findMany?.mockResolvedValue([
      {
        id: ITEM,
        name: 'Application service',
        description: null,
        amountMinor: 25_00_000_00,
        vatApplies: true,
        refusalRefundBps: 5000,
        archivedAt: null,
        updatedAt: NOW,
      },
    ]);
    const response = await send(fake, 'counsellor', 'GET', '/fee-schedule/publication');
    const { text, itemCount, generatedOn } = response.json<{
      text: string;
      itemCount: number;
      generatedOn: string;
    }>();
    expect(itemCount).toBe(1);
    expect(generatedOn).toBe(TODAY);
    expect(text).toContain('Fees of Synthetic Consultancy Pvt Ltd');
    expect(text).toContain('Application service: Rs 25,00,000.00 plus VAT');
    expect(text).toContain('50% of what was paid for this fee is refunded');
    expect(text).not.toMatch(/guarantee|cash/i);
  });
});

describe('remittances', () => {
  const url = `/applications/${APPLICATION}/remittances`;

  function applicationWithNoc(fake: Fake, nocStatus: string | null): void {
    fake.tenant.application?.findUnique?.mockResolvedValue({
      id: APPLICATION,
      studentId: STUDENT,
      nocStatus,
    });
    fake.tenant.student?.count?.mockResolvedValue(1);
    fake.tenant.remittance?.create?.mockResolvedValue({ id: RECORD });
  }

  it.each([null, 'applied'])('refuses with the NOC gate when the NOC is %s', async (nocStatus) => {
    const fake = fakeWithMember();
    applicationWithNoc(fake, nocStatus);
    const response = await send(fake, 'counsellor', 'POST', url, validRemittance);
    expect(conflictIssues(response)).toEqual([
      { path: 'noc_gate', message: 'noc_not_issued' },
      { path: 'rule', message: 'np.noc-before-payment' },
    ]);
    expect(fake.tenant.remittance?.create).not.toHaveBeenCalled();
  });

  it('records it once the NOC is issued, and audits', async () => {
    const fake = fakeWithMember();
    applicationWithNoc(fake, 'issued');
    const response = await send(fake, 'finance', 'POST', url, validRemittance);
    expect(response.json()).toEqual({ remittanceId: RECORD, applicationId: APPLICATION });
    expect(auditActionsOf(fake.tenant)).toEqual(['remittance.record']);
  });

  it.each<[Role, Record<string, unknown>]>([
    ['finance', { branchId: { in: [BRANCH] } }],
    ['documentation_officer', { documentationOfficerMemberId: ME }],
  ])('checks the application’s student in the %s’s scope', async (role, scope) => {
    const fake = fakeWithMember();
    applicationWithNoc(fake, 'issued');
    await send(fake, role, 'GET', url);
    expect(fake.tenant.student?.count).toHaveBeenCalledWith({
      where: { AND: [{ id: STUDENT }, scope] },
    });
  });

  it('refuses a payment date in the future', async () => {
    const fake = fakeWithMember();
    applicationWithNoc(fake, 'issued');
    const response = await send(fake, 'owner', 'POST', url, {
      ...validRemittance,
      paidOn: TOMORROW,
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });
});

describe('GET /fees/vat-terms', () => {
  const NP_VERSION = packs.countries.get('np')?.manifest.version ?? '';
  const terms = (fake: Fake, packLibrary: PackLibrary, role: Role = 'finance') =>
    send(
      fake,
      role,
      'GET',
      '/fees/vat-terms',
      undefined,
      feeRoutes({ clock: () => NOW, packs: packLibrary }),
    );

  function withVatNumber(): Fake {
    const fake = fakeWithMember();
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
      vatNumber: SYNTHETIC_VAT_NUMBER,
      legalName: 'Synthetic Consultancy Pvt Ltd',
    });
    return fake;
  }

  it('returns the VAT number and the pack rate, with only the output fields', async () => {
    const response = await terms(withVatNumber(), packsWithVatRate(SYNTHETIC_RATE_BPS));
    expect(response.json()).toEqual({
      vatNumber: SYNTHETIC_VAT_NUMBER,
      rateBasisPoints: SYNTHETIC_RATE_BPS,
      packCode: 'np',
      packVersion: NP_VERSION,
      unavailableReason: null,
    });
  });

  it('gives no rate without a VAT number: no_vat_number', async () => {
    const response = await terms(fakeWithMember(), packsWithVatRate(SYNTHETIC_RATE_BPS));
    expect(response.json()).toEqual({
      vatNumber: null,
      rateBasisPoints: null,
      packCode: 'np',
      packVersion: NP_VERSION,
      unavailableReason: 'no_vat_number',
    });
  });

  it('gives no rate when the pack has no VAT figure: rate_unavailable', async () => {
    const response = await terms(withVatNumber(), packsWithVatFigure(null));
    expect(response.json()).toMatchObject({
      vatNumber: SYNTHETIC_VAT_NUMBER,
      rateBasisPoints: null,
      unavailableReason: 'rate_unavailable',
    });
  });

  it('gives no rate when the figure is disputed (value null): rate_unavailable', async () => {
    const disputed = packsWithVatFigure({
      code: VAT_FIGURE_CODE,
      label_en: 'Synthetic disputed rate',
      value: null,
      candidates: [{ kind: 'rate', basis_points: SYNTHETIC_RATE_BPS }],
      source_ids: ['SYNTHETIC'],
      retrieved_on: '2026-12-07',
      confidence: 'L',
    });
    const response = await terms(withVatNumber(), disputed);
    expect(response.json()).toMatchObject({
      rateBasisPoints: null,
      unavailableReason: 'rate_unavailable',
    });
  });

  it('agrees with issuing: a rate_unavailable preview means the invoice is refused', async () => {
    const fake = withVatNumber();
    readyToIssue(fake);
    const withoutRate = feeRoutes({ clock: () => NOW, packs: packsWithVatFigure(null) });
    const issued = await send(fake, 'finance', 'POST', '/invoices', validInvoice, withoutRate);
    expect(conflictIssues(issued)).toContainEqual({ path: 'vat', message: 'vat_rate_unavailable' });
  });
});

describe('/fees/students/search in a support session', () => {
  it('runs, audited as support with the search event, without a membership', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, supportInOrg(), {
      method: 'POST',
      url: '/fees/students/search',
      body: { text: SYNTHETIC.studentName },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['support.read', 'fee.student_search']);
    expect(fake.tenant.membership?.findFirst).not.toHaveBeenCalled();
    expect(JSON.stringify(fake.tenant.auditEvent?.create?.mock.calls)).not.toContain(
      SYNTHETIC.studentName,
    );
  });
});

describe('while the organisation is suspended', () => {
  const suspended = (role: Role) => ({
    ...actorAs(role),
    kind: 'member' as const,
    organisationStatus: 'suspended' as const,
  });

  function refundAt(fake: Fake, status: string): void {
    studentInScope(fake);
    fake.tenant.refund?.findUnique?.mockResolvedValue({ id: RECORD, studentId: STUDENT });
    fake.tenant.refund?.findUniqueOrThrow?.mockResolvedValue({ status });
  }

  it('records a receipt (Nepali fee rules keep it open)', async () => {
    const fake = fakeWithMember();
    invoiceState(fake, {});
    fake.tenant.numberSeries?.upsert?.mockResolvedValue({ next: 2 });
    fake.tenant.receipt?.create?.mockResolvedValue({ id: RECEIPT });
    const response = await call(routes, fake, suspended('finance'), {
      method: 'POST',
      url: `/invoices/${INVOICE}/receipts`,
      body: { ...validReceipt, amountMinor: 6_000 },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['receipt.record']);
  });

  it('decides a refund', async () => {
    const fake = fakeWithMember();
    refundAt(fake, 'requested');
    const response = await call(routes, fake, suspended('owner'), {
      method: 'POST',
      url: `/refunds/${RECORD}/decision`,
      body: { decision: 'approved' },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['refund.decide']);
  });

  it('records the payment of a refund', async () => {
    const fake = fakeWithMember();
    refundAt(fake, 'approved');
    const response = await call(routes, fake, suspended('finance'), {
      method: 'POST',
      url: `/refunds/${RECORD}/payment`,
      body: { paidOn: TODAY, channel: 'connect_ips', reference: 'SYNTH-REF-001' },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['refund.record_payment']);
  });

  it.each([
    ['POST', `/invoices`, validInvoice],
    ['POST', `/receipts/${RECEIPT}/void`, { reason: 'Synthetic reason' }],
    ['POST', `/students/${STUDENT}/refunds`, { amountMinor: 1, reasonCategory: 'overpayment' }],
  ] as const)('still refuses %s %s', async (method, url, body) => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, suspended('owner'), { method, url, body });
    expect(response.json()).toMatchObject({ error: { code: 'organisation_suspended' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});
