import { describe, expect, it } from 'vitest';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError } from '../../platform/errors';
import { flexibleFakeDatabase } from '../../test/fake-tenant';
import { actorAs, BRANCH, ME } from '../../test/route-contract';
import type { Role } from '@aos/shared';
import { readComplianceBoard } from './board.service';
import type { ComplianceWork } from './compliance-work';
import { addGrievanceNote, resolveGrievance } from './grievances.service';
import { recordLicence, updateLicence } from './licences.service';
import {
  buildReportContent,
  MAX_REPORT_SECTION_ROWS,
  markReportSubmitted,
} from './reports.service';

const NOW = new Date('2026-12-07T10:00:00.000Z');
const OLD_LICENCE = '131313131313131313131313';
const NEW_LICENCE = '181818181818181818181818';
const GRIEVANCE = '191919191919191919191919';
const APPLICATION = '202020202020202020202020';
const PROVIDER = '212121212121212121212121';

type Fake = ReturnType<typeof flexibleFakeDatabase>;

function workFor(fake: Fake, role: Role = 'owner'): ComplianceWork {
  return {
    db: fake.tenant as unknown as TenantTransaction,
    actor: actorAs(role),
    memberId: ME,
    now: NOW,
    requestId: 'synthetic-request',
  };
}

async function refusal(work: Promise<unknown>): Promise<AppError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

const licenceBody = {
  number: 'SYNTH-LICENCE-001',
  issuingBody: 'Synthetic issuing body',
  issuedOn: '2026-12-01',
  expiresOn: '2027-12-01',
};

describe('recording a licence', () => {
  function withOffice(fake: Fake) {
    fake.tenant.branch?.findFirst?.mockResolvedValue({ id: BRANCH, name: 'Synthetic Office' });
    fake.tenant.branchLicence?.create?.mockResolvedValue({ id: NEW_LICENCE });
  }

  it('keeps the current licence as history, replaced by the new one', async () => {
    const fake = flexibleFakeDatabase();
    withOffice(fake);
    fake.tenant.branchLicence?.findFirst?.mockResolvedValue({ id: OLD_LICENCE });
    await recordLicence(workFor(fake), BRANCH, licenceBody);
    expect(fake.tenant.branchLicence?.updateMany).toHaveBeenCalledWith({
      where: { id: OLD_LICENCE, currentSlot: BRANCH },
      data: { currentSlot: OLD_LICENCE, replacedAt: NOW },
    });
    expect(fake.tenant.branchLicence?.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: OLD_LICENCE },
        data: { replacedByLicenceId: NEW_LICENCE },
      }),
    );
  });

  it('refuses as a conflict when someone replaced the licence meanwhile', async () => {
    const fake = flexibleFakeDatabase();
    withOffice(fake);
    fake.tenant.branchLicence?.findFirst?.mockResolvedValue({ id: OLD_LICENCE });
    fake.tenant.branchLicence?.updateMany?.mockResolvedValue({ count: 0 });
    const error = await refusal(recordLicence(workFor(fake), BRANCH, licenceBody));
    expect(error.code).toBe('conflict');
    expect(fake.tenant.branchLicence?.create).not.toHaveBeenCalled();
  });

  it('refuses a change to a replaced licence', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.branchLicence?.findFirst?.mockResolvedValue({
      id: OLD_LICENCE,
      branchId: BRANCH,
      currentSlot: OLD_LICENCE,
      issuedOn: '2025-12-01',
      expiresOn: '2026-12-01',
    });
    const error = await refusal(updateLicence(workFor(fake), OLD_LICENCE, { number: 'SYNTH-2' }));
    expect(error.code).toBe('conflict');
  });

  it('refuses an expiry date moved to before the issue date', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.branchLicence?.findFirst?.mockResolvedValue({
      id: OLD_LICENCE,
      branchId: BRANCH,
      currentSlot: BRANCH,
      issuedOn: '2025-12-01',
      expiresOn: '2026-12-01',
    });
    const error = await refusal(
      updateLicence(workFor(fake), OLD_LICENCE, { expiresOn: '2025-12-01' }),
    );
    expect(error.code).toBe('invalid_input');
  });
});

describe('grievance rules', () => {
  it('lets the assigned counsellor add a note to their grievance', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.grievance?.findFirst?.mockResolvedValue({ id: GRIEVANCE, status: 'in_progress' });
    await addGrievanceNote(workFor(fake, 'counsellor'), GRIEVANCE, 'Synthetic note');
    expect(fake.tenant.grievance?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ id: GRIEVANCE }, { assignedMemberId: ME }] },
      }),
    );
    expect(fake.tenant.grievanceStep?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'note',
          text: 'Synthetic note',
          byMemberId: ME,
        }) as unknown,
      }),
    );
  });

  it('refuses a note on a closed grievance', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.grievance?.findFirst?.mockResolvedValue({ id: GRIEVANCE, status: 'closed' });
    const error = await refusal(addGrievanceNote(workFor(fake), GRIEVANCE, 'Synthetic note'));
    expect(error.code).toBe('conflict');
  });

  it.each([
    ['before it was received', '2026-12-01'],
    ['in the future', '2026-12-08'],
  ])('refuses a resolution dated %s', async (_case, resolvedOn) => {
    const fake = flexibleFakeDatabase();
    fake.tenant.grievance?.findFirst?.mockResolvedValue({
      id: GRIEVANCE,
      status: 'open',
      receivedOn: '2026-12-02',
    });
    const error = await refusal(
      resolveGrievance(workFor(fake), GRIEVANCE, { resolution: 'Synthetic', resolvedOn }),
    );
    expect(error.code).toBe('invalid_input');
  });

  it('accepts a resolution on the day it was received', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.grievance?.findFirst?.mockResolvedValue({
      id: GRIEVANCE,
      status: 'open',
      receivedOn: '2026-12-07',
    });
    await resolveGrievance(workFor(fake), GRIEVANCE, {
      resolution: 'Synthetic',
      resolvedOn: '2026-12-07',
    });
    expect(fake.tenant.grievance?.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: GRIEVANCE, status: 'open' },
        data: expect.objectContaining({ status: 'resolved', resolvedByMemberId: ME }) as unknown,
      }),
    );
  });

  it('limits a branch manager to the grievances of their offices and those assigned to them', async () => {
    const fake = flexibleFakeDatabase();
    await refusal(addGrievanceNote(workFor(fake, 'branch_manager'), GRIEVANCE, 'Synthetic'));
    expect(fake.tenant.grievance?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { id: GRIEVANCE },
            { OR: [{ branchId: { in: [BRANCH] } }, { assignedMemberId: ME }] },
          ],
        },
      }),
    );
  });
});

describe('report content', () => {
  const period = { kind: 'quarterly' as const, periodStart: '2026-07-17', periodEnd: '2026-10-17' };

  it('totals remittances per currency and never across currencies', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.remittance?.findMany?.mockResolvedValue([
      {
        applicationId: APPLICATION,
        paidOn: '2026-08-01',
        amountMinor: 100,
        currency: 'AUD',
        bank: 'B',
      },
      {
        applicationId: APPLICATION,
        paidOn: '2026-08-02',
        amountMinor: 250,
        currency: 'AUD',
        bank: 'B',
      },
      {
        applicationId: APPLICATION,
        paidOn: '2026-08-03',
        amountMinor: 999,
        currency: 'NPR',
        bank: 'B',
      },
    ]);
    fake.tenant.application?.findMany?.mockResolvedValue([
      { id: APPLICATION, courseName: 'Synthetic course', providerId: PROVIDER },
    ]);
    fake.tenant.provider?.findMany?.mockResolvedValue([
      { id: PROVIDER, name: 'Synthetic University' },
    ]);
    const content = await buildReportContent(workFor(fake), period, []);
    expect(content.remittanceTotals).toEqual([
      { currency: 'AUD', amountMinor: 350 },
      { currency: 'NPR', amountMinor: 999 },
    ]);
    expect(content.remittances[0]?.institution).toBe('Synthetic University');
  });

  it('reads visas granted inside the period, both days included', async () => {
    const fake = flexibleFakeDatabase();
    await buildReportContent(workFor(fake), period, []);
    expect(fake.tenant.visaCase?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { stage: 'granted', grantedOn: { gte: '2026-07-17', lte: '2026-10-17' } },
      }),
    );
  });

  it('refuses a period with more rows than one report holds', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.visaCase?.findMany?.mockResolvedValue(
      Array.from({ length: MAX_REPORT_SECTION_ROWS + 1 }, () => ({
        applicationId: APPLICATION,
        studentId: ME,
        destinationCountry: 'AU',
        grantedOn: '2026-08-01',
      })),
    );
    const error = await refusal(buildReportContent(workFor(fake), period, []));
    expect(error.code).toBe('conflict');
  });

  it('refuses a submission date in the future', async () => {
    const fake = flexibleFakeDatabase();
    const error = await refusal(
      markReportSubmitted(workFor(fake), GRIEVANCE, {
        submittedOn: '2026-12-08',
        submissionReference: 'SYNTH-SUB',
      }),
    );
    expect(error.code).toBe('invalid_input');
  });
});

describe('the compliance board', () => {
  it('counts open grievances and outstanding invoices of a branch manager’s offices only', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.branch?.findMany?.mockResolvedValue([{ id: BRANCH, name: 'Synthetic Office' }]);
    fake.tenant.grievance?.count?.mockResolvedValue(3);
    await readComplianceBoard(workFor(fake, 'branch_manager'));
    expect(fake.tenant.grievance?.count).toHaveBeenCalledWith({
      where: { status: { in: ['open', 'in_progress'] }, branchId: { in: [BRANCH] } },
    });
    expect(fake.tenant.invoice?.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ branchId: { in: [BRANCH] } }) as unknown,
    });
  });

  it('flags a missing licence and an expiring deposit per office', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.branch?.findMany?.mockResolvedValue([{ id: BRANCH, name: 'Synthetic Office' }]);
    fake.tenant.branchDeposit?.findMany?.mockResolvedValue([
      { branchId: BRANCH, expiresOn: '2027-03-07' },
    ]);
    const board = await readComplianceBoard(workFor(fake));
    expect(board.branches).toEqual([
      expect.objectContaining({ licenceStatus: 'missing', depositStatus: 'expiring' }),
    ]);
    const codes = board.flags.filter((flag) => flag.count > 0).map((flag) => flag.code);
    expect(codes).toEqual(expect.arrayContaining(['licence_missing', 'deposit_expiring']));
  });

  it('counts a counsellor with active students and no qualification record', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.branch?.findMany?.mockResolvedValue([]);
    fake.tenant.student?.groupBy?.mockResolvedValue([{ counsellorMemberId: ME }]);
    const board = await readComplianceBoard(workFor(fake));
    expect(
      board.flags.find((flag) => flag.code === 'counsellors_without_qualification'),
    ).toMatchObject({ count: 1, records: [{ type: 'member', id: ME }] });
  });
});
