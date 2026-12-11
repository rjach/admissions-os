import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveFieldKey, openField, sealField } from '../../platform/field-encryption';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  call,
  fakeWithMember,
  ME,
  ORG,
  RECORD,
  type Fake,
} from '../../test/route-contract';
import { visaRoutes } from './visa.routes';

/**
 * The funds worksheet through the routes. The arithmetic itself is tested
 * table by table in packages/shared/src/funds.test.ts; these tests are about
 * where the figures come from, what is sealed, and what is audited.
 */

const NOW = new Date('2026-12-06T10:00:00.000Z');
const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));
const packs = await loadPackLibrary(PACKS_DIRECTORY);
const fieldKey = deriveFieldKey(randomBytes(32));
const routes = visaRoutes({ clock: () => NOW, packs, fieldKey });
const au = packs.countries.get('au');
const AU_VERSION = au?.manifest.version ?? '';

const STUDENT = '111111111111111111111111';
const DOCUMENT_A = '222222222222222222222222';
const DOCUMENT_B = '333333333333333333333333';

function packAmount(code: string): number {
  const value = au?.figures.find((figure) => figure.code === code)?.value;
  if (value?.kind !== 'money') throw new Error(`No amount for ${code}`);
  return value.amount_minor;
}

function caseAt(fake: Fake, stage: string): void {
  fake.tenant.visaCase?.findUnique?.mockResolvedValue({
    id: RECORD,
    studentId: STUDENT,
    applicationId: RECORD,
    stage,
    counsellorMemberId: ME,
    documentationOfficerMemberId: null,
  });
  fake.tenant.student?.count?.mockResolvedValue(1);
  fake.tenant.visaCase?.findUniqueOrThrow?.mockResolvedValue({ destinationCountry: 'AU' });
}

const body = {
  partnerCount: 0,
  childCount: 0,
  tuitionFirstYearAudMinor: 3_000_000,
  travelAudMinor: 200_000,
  evidence: [
    { documentId: DOCUMENT_A, amountMinor: 1_000_000, currency: 'AUD' },
    { documentId: DOCUMENT_B, amountMinor: 400_000_000, currency: 'NPR' },
  ],
  exchangeRate: { nprMinorPerAud: 8853, ratedOn: '2026-12-05' },
};

const save = (fake: Fake, change: Record<string, unknown> = {}) =>
  call(routes, fake, actorAs('documentation_officer'), {
    method: 'PUT',
    url: `/visa-cases/${RECORD}/funds-worksheet`,
    body: { ...body, ...change },
  });

describe('PUT /visa-cases/:visaCaseId/funds-worksheet', () => {
  it('saves the worksheet with the pack figures, seals every amount, and audits it', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    fake.tenant.document?.count?.mockResolvedValue(2);
    const response = await save(fake);
    expect(response.json()).toEqual({ visaCaseId: RECORD, status: 'shortfall' });
    const created = fake.tenant.fundsWorksheet?.create?.mock.calls[0]?.[0] as {
      data: Record<string, unknown> & { amountsSealed: string };
    };
    expect(created.data).toMatchObject({
      orgId: ORG,
      visaCaseId: RECORD,
      studentId: STUDENT,
      packCode: 'au',
      packVersion: AU_VERSION,
      evidenceDocumentIds: [DOCUMENT_A, DOCUMENT_B],
      fundsStatus: 'shortfall',
      savedByMemberId: ME,
      savedAt: NOW,
    });
    const inClear = JSON.stringify({ ...created.data, amountsSealed: undefined });
    expect(inClear).not.toContain('400000000');
    expect(inClear).not.toContain('3000000');
    expect(auditActionsOf(fake.tenant)).toEqual(['funds_worksheet.save']);
  });

  it('works out the totals from the pack’s living cost, converting NPR rounded down', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    fake.tenant.document?.count?.mockResolvedValue(2);
    await save(fake);
    const created = fake.tenant.fundsWorksheet?.create?.mock.calls[0]?.[0] as {
      data: { amountsSealed: string };
    };
    const amounts = JSON.parse(
      openField(fieldKey, created.data.amountsSealed, {
        orgId: ORG,
        model: 'FundsWorksheet',
        field: 'amounts',
      }),
    ) as { result: { required: { totalAudMinor: number }; evidence: { nprAsAudMinor: number } } };
    expect(amounts.result.required.totalAudMinor).toBe(
      packAmount('au.living.student') + 3_000_000 + 200_000,
    );
    // 400,000,000 paisa at 8853 paisa per AUD is 4,518,242.39 cents: rounded down.
    expect(amounts.result.evidence.nprAsAudMinor).toBe(4_518_242);
  });

  it('keeps the pack figures with their sources on the worksheet', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    fake.tenant.document?.count?.mockResolvedValue(2);
    await save(fake);
    const created = fake.tenant.fundsWorksheet?.create?.mock.calls[0]?.[0] as {
      data: { figures: { code: string; sourceIds: string[]; retrievedOn: string }[] };
    };
    expect(created.data.figures.map((figure) => figure.code)).toEqual([
      'au.living.student',
      'au.living.partner',
      'au.living.child',
    ]);
    expect(created.data.figures.every((figure) => figure.sourceIds.length > 0)).toBe(true);
  });

  it('replaces a saved worksheet rather than adding a second', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'biometrics');
    fake.tenant.document?.count?.mockResolvedValue(2);
    fake.tenant.fundsWorksheet?.findFirst?.mockResolvedValue({ id: DOCUMENT_A });
    await save(fake);
    expect(fake.tenant.fundsWorksheet?.create).not.toHaveBeenCalled();
    expect(fake.tenant.fundsWorksheet?.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: DOCUMENT_A } }),
    );
  });

  it('saves with no total when there is NPR evidence and no rate', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    fake.tenant.document?.count?.mockResolvedValue(2);
    const response = await save(fake, { exchangeRate: undefined });
    expect(response.json()).toEqual({ visaCaseId: RECORD, status: 'rate_missing' });
  });

  it('answers not_found for evidence that is not an approved document of this student', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    fake.tenant.document?.count?.mockResolvedValue(1);
    const response = await save(fake);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.tenant.document?.count).toHaveBeenCalledWith({
      where: {
        id: { in: [DOCUMENT_A, DOCUMENT_B] },
        studentId: STUDENT,
        purpose: 'checklist',
        status: 'current',
        decision: 'approved',
      },
    });
    expect(fake.tenant.fundsWorksheet?.create).not.toHaveBeenCalled();
  });

  it.each(['ready_to_lodge', 'lodged', 'granted'])(
    'refuses a change at %s, which keeps the worksheet it was signed off with',
    async (stage) => {
      const fake = fakeWithMember();
      caseAt(fake, stage);
      const response = await save(fake);
      expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    },
  );

  it('accepts a change while further information is requested', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'further_information_requested');
    fake.tenant.document?.count?.mockResolvedValue(2);
    const response = await save(fake);
    expect(response.statusCode).toBe(200);
  });
});

describe('POST /visa-cases/:visaCaseId/funds-worksheet/read', () => {
  const read = (fake: Fake) =>
    call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/visa-cases/${RECORD}/funds-worksheet/read`,
    });

  it('shows the current pack figures and the family rule before anything is saved, and audits the read', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    const response = await read(fake);
    const body = response.json<{
      saved: unknown;
      current: {
        pack: { code: string };
        figures: { code: string; amountMinor: number }[];
        familyRule: { code: string };
      };
    }>();
    expect(body.saved).toBeNull();
    expect(body.current.pack.code).toBe('au');
    expect(
      body.current.figures.find((figure) => figure.code === 'au.living.student')?.amountMinor,
    ).toBe(packAmount('au.living.student'));
    expect(body.current.familyRule.code).toBe('au.family.include');
    expect(auditActionsOf(fake.tenant)).toEqual(['funds_worksheet.read']);
  });

  it('opens the saved worksheet', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    const amounts = {
      partnerCount: 0,
      childCount: 0,
      tuitionFirstYearAudMinor: 1,
      travelAudMinor: 2,
      evidence: [],
      exchangeRate: null,
      result: {
        required: { components: [{ component: 'travel', amountMinor: 2 }], totalAudMinor: 3 },
        evidence: { audMinor: 0, nprMinor: 0, nprAsAudMinor: 0, totalAudMinor: 0 },
        shortfallAudMinor: 3,
        status: 'shortfall',
      },
    };
    fake.tenant.fundsWorksheet?.findFirst?.mockResolvedValue({
      packCode: 'au',
      packVersion: AU_VERSION,
      figures: [],
      amountsSealed: sealField(fieldKey, JSON.stringify(amounts), {
        orgId: ORG,
        model: 'FundsWorksheet',
        field: 'amounts',
      }),
      savedByMemberId: ME,
      savedAt: NOW,
    });
    const body = (await read(fake)).json<{ saved: Record<string, unknown> }>();
    expect(body.saved).toMatchObject({
      pack: { code: 'au', version: AU_VERSION },
      tuitionFirstYearAudMinor: 1,
      travelAudMinor: 2,
      result: { shortfallAudMinor: 3, status: 'shortfall' },
      savedAt: NOW.toISOString(),
    });
  });
});
