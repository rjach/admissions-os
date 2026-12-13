import { randomBytes } from 'node:crypto';
import { lineVatMinor } from '@aos/shared';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestMember,
  type TestOrganisation,
} from '../../test/tenant-harness';

/**
 * Fees against the real database, through the real routes. Organisation A
 * tries every fee route on organisation B's records and gets not_found, and
 * never sees them in a list. Inside one organisation: the counsellor and
 * finance scopes, the number series under concurrent writers, two receipts
 * racing for one outstanding amount, the refund owed after a refusal, the
 * NOC gate on remittances and the VAT refusal while the pack has no rate.
 */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';

interface OfB {
  scheduleItemId: string;
  studentId: string;
  studentName: string;
  invoiceId: string;
  receiptId: string;
  refundId: string;
  applicationId: string;
}
let ofB: OfB;

async function ok<T>(method: Method, url: string, body?: Record<string, unknown>): Promise<T> {
  const response = await session.request(method, url, body);
  if (response.statusCode !== 200) throw new Error(`${method} ${url}: ${response.body}`);
  return response.json<T>();
}

function today(): string {
  return session.clock.now().toISOString().slice(0, 10);
}

function suffix(): string {
  return randomBytes(4).toString('hex');
}

async function scheduleItem(
  org: TestOrganisation,
  fields: { amountMinor: number; vatApplies?: boolean; refusalRefundBps?: number },
): Promise<string> {
  session.signInAs(org.owner);
  const { scheduleItemId } = await ok<{ scheduleItemId: string }>('POST', '/fee-schedule', {
    name: 'Synthetic application service',
    amountMinor: fields.amountMinor,
    vatApplies: fields.vatApplies ?? false,
    refusalRefundBps: fields.refusalRefundBps ?? 0,
  });
  return scheduleItemId;
}

async function student(
  org: TestOrganisation,
  options: { branchId?: string; counsellor?: TestMember; name?: string } = {},
): Promise<string> {
  session.signInAs(org.owner);
  const { studentId } = await ok<{ studentId: string }>('POST', '/students', {
    fullName: options.name ?? `Synthetic Fee Student ${suffix()}`,
    phone: syntheticPhone(),
    branchId: options.branchId ?? org.branchId,
    ...(options.counsellor ? { counsellorMemberId: options.counsellor.memberId } : {}),
  });
  return studentId;
}

async function invoice(
  org: TestOrganisation,
  studentId: string,
  scheduleItemId: string,
): Promise<{ invoiceId: string; number: string }> {
  session.signInAs(org.finance);
  return ok('POST', '/invoices', { studentId, lines: [{ scheduleItemId }] });
}

async function receipt(
  org: TestOrganisation,
  invoiceId: string,
  amountMinor: number,
): Promise<{ receiptId: string; number: string }> {
  session.signInAs(org.finance);
  return ok('POST', `/invoices/${invoiceId}/receipts`, {
    amountMinor,
    channel: 'bank_deposit',
    paidOn: today(),
    bankReference: `SYNTH-REF-${suffix()}`,
  });
}

/** An application written directly: the gated path to one is proved in applications.int.test.ts. */
async function application(org: TestOrganisation, studentId: string): Promise<string> {
  const created = await runWithContext({ requestId: 'harness', actor: org.owner.actor }, () =>
    db.tenant.application.create({
      data: {
        orgId: org.orgId,
        studentId,
        providerId: randomBytes(12).toString('hex'),
        destinationCountry: 'AU',
        courseName: 'Synthetic Diploma',
        intake: '2027-02',
        stage: 'accepted_deposit_paid',
        stageChangedAt: new Date(),
        branchId: org.branchId,
        createdByMemberId: org.owner.memberId,
      },
      select: { id: true },
    }),
  );
  return created.id;
}

/** A refused visa case written directly: the stage path to one is proved in visa.int.test.ts. */
async function refusedVisaCase(
  org: TestOrganisation,
  studentId: string,
  branchId: string,
): Promise<void> {
  const caseId = randomBytes(12).toString('hex');
  await runWithContext({ requestId: 'harness', actor: org.owner.actor }, () =>
    db.tenant.visaCase.create({
      data: {
        orgId: org.orgId,
        applicationId: randomBytes(12).toString('hex'),
        studentId,
        studentSlot: caseId,
        destinationCountry: 'AU',
        packCode: 'au',
        packVersion: 'synthetic',
        stage: 'refused',
        stageChangedAt: new Date(),
        branchId,
        openedByMemberId: org.owner.memberId,
      },
      select: { id: true },
    }),
  );
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'fees-a');
  orgB = await createTestOrganisation(db, 'fees-b');

  const studentName = `Synthetic Fees B ${suffix()}`;
  const scheduleItemId = await scheduleItem(orgB, { amountMinor: 10_000, refusalRefundBps: 5000 });
  const studentId = await student(orgB, { name: studentName });
  const { invoiceId } = await invoice(orgB, studentId, scheduleItemId);
  const { receiptId } = await receipt(orgB, invoiceId, 4_000);
  session.signInAs(orgB.finance);
  const { refundId } = await ok<{ refundId: string }>('POST', `/students/${studentId}/refunds`, {
    amountMinor: 1_000,
    reasonCategory: 'visa_refused',
  });
  await refusedVisaCase(orgB, studentId, orgB.branchId);
  const applicationId = await application(orgB, studentId);
  ofB = { scheduleItemId, studentId, studentName, invoiceId, receiptId, refundId, applicationId };
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('isolation between organisations', () => {
  it.each<[string, Method, (b: OfB) => string, ((b: OfB) => Record<string, unknown>) | undefined]>([
    ['read B’s invoice', 'GET', (b) => `/invoices/${b.invoiceId}`, undefined],
    ['void B’s invoice', 'POST', (b) => `/invoices/${b.invoiceId}/void`, () => ({ reason: 'x' })],
    [
      'record a receipt on B’s invoice',
      'POST',
      (b) => `/invoices/${b.invoiceId}/receipts`,
      () => ({ amountMinor: 1, channel: 'esewa', paidOn: '2026-12-01', bankReference: 'SYNTH-A' }),
    ],
    ['read B’s receipt', 'GET', (b) => `/receipts/${b.receiptId}`, undefined],
    ['void B’s receipt', 'POST', (b) => `/receipts/${b.receiptId}/void`, () => ({ reason: 'x' })],
    ['read B’s student’s fees', 'GET', (b) => `/students/${b.studentId}/fees`, undefined],
    [
      'request a refund for B’s student',
      'POST',
      (b) => `/students/${b.studentId}/refunds`,
      () => ({ amountMinor: 1, reasonCategory: 'overpayment' }),
    ],
    [
      'decide B’s refund',
      'POST',
      (b) => `/refunds/${b.refundId}/decision`,
      () => ({ decision: 'approved' }),
    ],
    [
      'pay B’s refund',
      'POST',
      (b) => `/refunds/${b.refundId}/payment`,
      () => ({ paidOn: '2026-12-01', channel: 'cheque', reference: 'SYNTH-A' }),
    ],
    [
      'change B’s schedule item',
      'PATCH',
      (b) => `/fee-schedule/${b.scheduleItemId}`,
      () => ({ amountMinor: 1 }),
    ],
    [
      'archive B’s schedule item',
      'POST',
      (b) => `/fee-schedule/${b.scheduleItemId}/archive`,
      undefined,
    ],
    [
      'invoice B’s student',
      'POST',
      () => '/invoices',
      (b) => ({ studentId: b.studentId, lines: [{ scheduleItemId: b.scheduleItemId }] }),
    ],
    [
      'list remittances on B’s application',
      'GET',
      (b) => `/applications/${b.applicationId}/remittances`,
      undefined,
    ],
    [
      'record a remittance on B’s application',
      'POST',
      (b) => `/applications/${b.applicationId}/remittances`,
      () => ({
        bank: 'Synthetic Bank',
        paidOn: '2026-12-01',
        amountMinor: 1,
        currency: 'AUD',
        reference: 'SYNTH-A',
      }),
    ],
  ])('A’s owner cannot %s: not_found', async (_what, method, url, body) => {
    session.signInAs(orgA.owner);
    const response = await session.request(method, url(ofB), body?.(ofB));
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('A cannot put B’s schedule item on an invoice to A’s own student', async () => {
    const own = await student(orgA);
    session.signInAs(orgA.owner);
    const response = await session.request('POST', '/invoices', {
      studentId: own,
      lines: [{ scheduleItemId: ofB.scheduleItemId }],
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it.each([
    ['/invoices', 'invoiceId'],
    ['/receipts', 'receiptId'],
    ['/refunds', 'refundId'],
    ['/fee-schedule', 'scheduleItemId'],
  ] as const)('A’s %s list never shows B’s record', async (url, key) => {
    session.signInAs(orgA.owner);
    const page = await ok<{ items: { id: string }[] }>('GET', `${url}?limit=100`);
    expect(page.items.map((item) => item.id)).not.toContain(ofB[key]);
  });

  it('A’s owed-after-refusal list and student search never show B’s student', async () => {
    session.signInAs(orgA.owner);
    const owed = await ok<{ items: { student: { id: string } }[] }>(
      'GET',
      '/fees/owed-after-refusal?limit=100',
    );
    expect(owed.items.map((item) => item.student.id)).not.toContain(ofB.studentId);
    const found = await ok<{ items: unknown[] }>('POST', '/fees/students/search', {
      text: ofB.studentName,
    });
    expect(found.items).toEqual([]);
  });

  it('B’s records are unchanged after A’s attempts', async () => {
    session.signInAs(orgB.owner);
    const fees = await ok<{
      invoices: { receivedMinor: number; paymentStatus: string }[];
      refunds: { status: string }[];
      refusalRefund: { owedMinor: number } | null;
    }>('GET', `/students/${ofB.studentId}/fees`);
    expect(fees.invoices).toMatchObject([{ receivedMinor: 4_000, paymentStatus: 'part_paid' }]);
    expect(fees.refunds).toMatchObject([{ status: 'requested' }]);
    // 4000 received × 50 % = 2000; nothing paid yet.
    expect(fees.refusalRefund).toEqual({ owedMinor: 2_000 });
    const remittances = await ok<{ items: unknown[] }>(
      'GET',
      `/applications/${ofB.applicationId}/remittances`,
    );
    expect(remittances.items).toEqual([]);
  });
});

describe('scope inside one organisation', () => {
  it('finance sees fees of their branch only, and never the student record', async () => {
    session.signInAs(orgA.owner);
    const { branchId: otherBranch } = await ok<{ branchId: string }>('POST', '/branches', {
      name: `Synthetic branch ${suffix()}`,
    });
    const item = await scheduleItem(orgA, { amountMinor: 5_000 });
    const elsewhere = await student(orgA, { branchId: otherBranch });
    session.signInAs(orgA.owner);
    const { invoiceId } = await ok<{ invoiceId: string }>('POST', '/invoices', {
      studentId: elsewhere,
      lines: [{ scheduleItemId: item }],
    });

    session.signInAs(orgA.finance);
    expect((await session.request('GET', `/students/${elsewhere}/fees`)).statusCode).toBe(404);
    expect((await session.request('GET', `/invoices/${invoiceId}`)).statusCode).toBe(404);
    const page = await ok<{ items: { id: string }[] }>('GET', '/invoices?limit=100');
    expect(page.items.map((row) => row.id)).not.toContain(invoiceId);

    const own = await student(orgA);
    session.signInAs(orgA.finance);
    expect((await session.request('GET', `/students/${own}/fees`)).statusCode).toBe(200);
    const record = await session.request('GET', `/students/${own}`);
    expect(record.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('a counsellor reads the fees of their own students only and issues nothing', async () => {
    const item = await scheduleItem(orgA, { amountMinor: 5_000 });
    const theirs = await student(orgA, { counsellor: orgA.counsellor });
    const notTheirs = await student(orgA, { counsellor: orgA.manager });
    await invoice(orgA, theirs, item);

    session.signInAs(orgA.counsellor);
    const fees = await ok<{ invoices: unknown[] }>('GET', `/students/${theirs}/fees`);
    expect(fees.invoices).toHaveLength(1);
    expect((await session.request('GET', `/students/${notTheirs}/fees`)).statusCode).toBe(404);
    const issue = await session.request('POST', '/invoices', {
      studentId: theirs,
      lines: [{ scheduleItemId: item }],
    });
    expect(issue.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('keeps the counsellor scope on fee records in step when the student is reassigned', async () => {
    const item = await scheduleItem(orgA, { amountMinor: 5_000 });
    const studentId = await student(orgA, { counsellor: orgA.manager });
    const { invoiceId } = await invoice(orgA, studentId, item);
    session.signInAs(orgA.owner);
    await ok('POST', `/students/${studentId}/assign`, {
      counsellorMemberId: orgA.counsellor.memberId,
    });
    session.signInAs(orgA.counsellor);
    const page = await ok<{ items: { id: string }[] }>('GET', '/invoices?limit=100');
    expect(page.items.map((row) => row.id)).toContain(invoiceId);
  });
});

describe('number series and concurrent writers', () => {
  const WRITERS = 8;

  it('gives every invoice its own number, continuous from 1, with losers told to retry', async () => {
    const org = await createTestOrganisation(db, 'fees-series');
    const item = await scheduleItem(org, { amountMinor: 1_000 });
    const students = await Promise.all(Array.from({ length: WRITERS }, async () => student(org)));
    session.signInAs(org.finance);
    const issue = (studentId: string) =>
      session.request('POST', '/invoices', { studentId, lines: [{ scheduleItemId: item }] });

    const first = await Promise.all(students.map(issue));
    const statuses = first.map((response) => response.statusCode);
    expect(statuses.every((status) => status === 200 || status === 409)).toBe(true);
    for (const response of first.filter((r) => r.statusCode === 409)) {
      expect(response.json()).toMatchObject({
        error: { code: 'conflict', issues: [{ path: 'retry', message: 'concurrent_change' }] },
      });
    }
    const numbers = first
      .filter((response) => response.statusCode === 200)
      .map((response) => response.json<{ number: string }>().number);
    // Retry the losers one at a time, as a client would.
    for (const [index, response] of first.entries()) {
      if (response.statusCode !== 409) continue;
      const studentId = students[index];
      if (studentId === undefined) throw new Error('missing student');
      numbers.push(
        (
          await ok<{ number: string }>('POST', '/invoices', {
            studentId,
            lines: [{ scheduleItemId: item }],
          })
        ).number,
      );
    }
    const expected = Array.from(
      { length: WRITERS },
      (_unused, index) => `INV-${String(index + 1).padStart(6, '0')}`,
    );
    expect([...numbers].sort()).toEqual(expected);
  });

  it('lets only one of two receipts for the whole outstanding amount through', async () => {
    const org = await createTestOrganisation(db, 'fees-race');
    const item = await scheduleItem(org, { amountMinor: 7_000 });
    const studentId = await student(org);
    const { invoiceId } = await invoice(org, studentId, item);
    session.signInAs(org.finance);
    const pay = () =>
      session.request('POST', `/invoices/${invoiceId}/receipts`, {
        amountMinor: 7_000,
        channel: 'fonepay',
        paidOn: today(),
        bankReference: `SYNTH-REF-${suffix()}`,
      });
    const results = await Promise.all([pay(), pay(), pay()]);
    expect(results.filter((response) => response.statusCode === 200)).toHaveLength(1);
    expect(results.every((r) => r.statusCode === 200 || r.statusCode === 409)).toBe(true);
    const again = await pay();
    expect(again.json()).toMatchObject({
      error: { issues: [{ path: 'body.amountMinor', message: 'exceeds_outstanding' }] },
    });
    const fees = await ok<{ totals: { receivedMinor: number; outstandingMinor: number } }>(
      'GET',
      `/students/${studentId}/fees`,
    );
    expect(fees.totals).toMatchObject({ receivedMinor: 7_000, outstandingMinor: 0 });
  });
});

describe('the fee cycle inside one organisation', () => {
  it('invoices, receives, refuses a void with receipts, refunds after a refusal and lists what is owed', async () => {
    const item = await scheduleItem(orgA, { amountMinor: 20_000, refusalRefundBps: 2500 });
    const studentId = await student(orgA);
    const { invoiceId } = await invoice(orgA, studentId, item);
    const { receiptId } = await receipt(orgA, invoiceId, 20_000);

    session.signInAs(orgA.owner);
    const voidRefused = await session.request('POST', `/invoices/${invoiceId}/void`, {
      reason: 'Synthetic reason',
    });
    expect(voidRefused.json()).toMatchObject({
      error: { issues: [{ path: 'invoice', message: 'invoice_has_receipts' }] },
    });

    await refusedVisaCase(orgA, studentId, orgA.branchId);
    session.signInAs(orgA.finance);
    const owedBefore = await ok<{ items: { student: { id: string }; owedMinor: number }[] }>(
      'GET',
      '/fees/owed-after-refusal?limit=100',
    );
    expect(owedBefore.items).toContainEqual(
      expect.objectContaining({
        student: expect.objectContaining({ id: studentId }) as unknown,
        owedMinor: 5_000,
      }),
    );

    const { refundId } = await ok<{ refundId: string }>('POST', `/students/${studentId}/refunds`, {
      invoiceId,
      amountMinor: 5_000,
      reasonCategory: 'visa_refused',
    });
    const tooMuch = await session.request('POST', `/students/${studentId}/refunds`, {
      amountMinor: 15_001,
      reasonCategory: 'overpayment',
    });
    expect(tooMuch.json()).toMatchObject({
      error: { issues: [{ path: 'body.amountMinor', message: 'exceeds_refundable' }] },
    });
    const notFinance = await session.request('POST', `/refunds/${refundId}/decision`, {
      decision: 'approved',
    });
    expect(notFinance.json()).toMatchObject({ error: { code: 'forbidden' } });

    session.signInAs(orgA.owner);
    await ok('POST', `/refunds/${refundId}/decision`, { decision: 'approved' });
    session.signInAs(orgA.finance);
    await ok('POST', `/refunds/${refundId}/payment`, {
      paidOn: today(),
      channel: 'bank_transfer',
      reference: `SYNTH-REF-${suffix()}`,
    });

    const relied = await session.request('POST', `/receipts/${receiptId}/void`, {
      reason: 'Synthetic reason',
    });
    expect(relied.json()).toMatchObject({
      error: { issues: [{ path: 'receipt', message: 'refunds_exceed_received' }] },
    });

    const owedAfter = await ok<{ items: { student: { id: string } }[] }>(
      'GET',
      '/fees/owed-after-refusal?limit=100',
    );
    expect(owedAfter.items.map((row) => row.student.id)).not.toContain(studentId);

    const printed = await ok<{ issuer: { branch: { id: string } }; receipts: unknown[] }>(
      'GET',
      `/invoices/${invoiceId}`,
    );
    expect(printed.issuer.branch.id).toBe(orgA.branchId);
    expect(printed.receipts).toHaveLength(1);
    const audit = await runWithContext({ requestId: 'harness', actor: orgA.owner.actor }, () =>
      db.tenant.auditEvent.findMany({
        where: { resourceId: { in: [invoiceId, receiptId, refundId] } },
        select: { action: true },
      }),
    );
    expect(audit.map((event) => event.action).sort()).toEqual(
      [
        'invoice.issue',
        'receipt.record',
        'refund.decide',
        'refund.record_payment',
        'refund.request',
      ].sort(),
    );
  });

  it('searches students by name with pattern characters as plain text', async () => {
    session.signInAs(orgA.finance);
    const response = await session.request('POST', '/fees/students/search', { text: '.*(' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ items: [] });
  });

  it('names the student’s applications on the fees page for finance, with the NOC state', async () => {
    const studentId = await student(orgA);
    const applicationId = await application(orgA, studentId);
    session.signInAs(orgA.finance);
    const fees = await ok<{ applications: { id: string; nocIssued: boolean }[] }>(
      'GET',
      `/students/${studentId}/fees`,
    );
    expect(fees.applications).toMatchObject([{ id: applicationId, nocIssued: false }]);
  });

  it('records a remittance only once the NOC is issued', async () => {
    const studentId = await student(orgA);
    const applicationId = await application(orgA, studentId);
    const body = {
      bank: 'Synthetic Bank',
      paidOn: today(),
      amountMinor: 1_500_000,
      currency: 'AUD',
      reference: `SYNTH-REMIT-${suffix()}`,
    };
    session.signInAs(orgA.finance);
    const refused = await session.request(
      'POST',
      `/applications/${applicationId}/remittances`,
      body,
    );
    expect(refused.json()).toMatchObject({
      error: {
        code: 'conflict',
        issues: [
          { path: 'noc_gate', message: 'noc_not_issued' },
          { path: 'rule', message: 'np.noc-before-payment' },
        ],
      },
    });
    session.signInAs(orgA.owner);
    await ok('PUT', `/applications/${applicationId}/noc`, {
      status: 'issued',
      appliedOn: today(),
      issuedOn: today(),
      nocNumber: 'SYNTHETIC-NOC-000',
    });
    session.signInAs(orgA.finance);
    await ok('POST', `/applications/${applicationId}/remittances`, body);
    const listed = await ok<{ items: { currency: string; amountMinor: number }[] }>(
      'GET',
      `/applications/${applicationId}/remittances`,
    );
    expect(listed.items).toMatchObject([{ currency: 'AUD', amountMinor: 1_500_000 }]);
  });
});

describe('VAT', () => {
  it('shows each organisation its own VAT terms; B’s VAT number never appears for A', async () => {
    session.signInAs(orgB.owner);
    await ok('PUT', '/organisation', {
      legalName: 'Synthetic B Pvt Ltd',
      licenceNumber: 'SYNTHETIC-LIC-B',
      vatNumber: 'SYNTH-VAT-ORG-B',
    });
    session.signInAs(orgA.finance);
    const ofA = await session.request('GET', '/fees/vat-terms');
    expect(ofA.statusCode).toBe(200);
    expect(ofA.body).not.toContain('SYNTH-VAT-ORG-B');
    expect(ofA.json()).toMatchObject({ vatNumber: null, unavailableReason: 'no_vat_number' });
    session.signInAs(orgB.finance);
    expect((await ok<{ vatNumber: string }>('GET', '/fees/vat-terms')).vatNumber).toBe(
      'SYNTH-VAT-ORG-B',
    );
  });

  it('charges VAT at the np pack rate the preview shows, and none on a line without VAT', async () => {
    const org = await createTestOrganisation(db, 'fees-vat');
    session.signInAs(org.owner);
    await ok('PUT', '/organisation', {
      legalName: 'Synthetic VAT Pvt Ltd',
      licenceNumber: 'SYNTHETIC-LIC-VAT',
      vatNumber: 'SYNTH-VAT-000',
    });
    const withVat = await scheduleItem(org, { amountMinor: 1_050, vatApplies: true });
    const withoutVat = await scheduleItem(org, { amountMinor: 1_000, vatApplies: false });
    const studentId = await student(org);
    session.signInAs(org.finance);
    const terms = await ok<{
      rateBasisPoints: number | null;
      packCode: string;
      packVersion: string;
      unavailableReason: string | null;
    }>('GET', '/fees/vat-terms');
    expect(terms.unavailableReason).toBeNull();
    const rate = terms.rateBasisPoints;
    if (rate === null) throw new Error('the np pack has no VAT rate');
    const issued = await ok<{ invoiceId: string; number: string }>('POST', '/invoices', {
      studentId,
      lines: [{ scheduleItemId: withVat }, { scheduleItemId: withoutVat }],
    });
    expect(issued.number).toBe('INV-000001');
    const printed = await ok<{
      issuer: { vatNumber: string | null };
      vat: unknown;
      lines: { vatMinor: number }[];
      vatMinor: number;
      totalMinor: number;
    }>('GET', `/invoices/${issued.invoiceId}`);
    const expectedVat = lineVatMinor(1_050, rate);
    expect(printed).toMatchObject({
      issuer: { vatNumber: 'SYNTH-VAT-000' },
      vat: { rateBasisPoints: rate, packCode: terms.packCode, packVersion: terms.packVersion },
      lines: [{ vatMinor: expectedVat }, { vatMinor: 0 }],
      vatMinor: expectedVat,
      totalMinor: 2_050 + expectedVat,
    });
  });
});
