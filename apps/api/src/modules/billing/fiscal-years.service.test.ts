import { describe, expect, it, vi } from 'vitest';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { startFiscalYear, takeNextPlatformNumber } from './fiscal-years.service';

function fakeDb(series: object[] = []) {
  const fakes = {
    platformInvoiceSeries: {
      findMany: vi.fn().mockResolvedValue(series),
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      create: vi.fn().mockResolvedValue({ id: 's1' }),
      update: vi.fn().mockResolvedValue({ nextNumber: 2 }),
    },
  };
  return { db: fakes as unknown as AdminTransaction, fakes: fakes.platformInvoiceSeries };
}

describe('startFiscalYear', () => {
  it('ends the current year and starts both series at 1', async () => {
    const { db, fakes } = fakeDb();
    await startFiscalYear(db, { label: '2083/84', reason: 'New fiscal year' });
    expect(fakes.updateMany).toHaveBeenCalledWith({
      where: { current: true },
      data: { current: false },
    });
    const created = fakes.create.mock.calls.map(
      (call: unknown[]) => (call[0] as { data: object }).data,
    );
    expect(created).toEqual([
      { kind: 'invoice', fiscalYearLabel: '2083/84', nextNumber: 1, current: true },
      { kind: 'credit_note', fiscalYearLabel: '2083/84', nextNumber: 1, current: true },
    ]);
  });

  it('lets the first fiscal year ever be any valid label', async () => {
    const { db, fakes } = fakeDb([]);
    await expect(startFiscalYear(db, { label: '2090/91', reason: 'First year' })).resolves.toEqual({
      fiscalYearLabel: '2090/91',
    });
    expect(fakes.create).toHaveBeenCalledTimes(2);
  });

  it('starts the year after the latest one', async () => {
    const { db, fakes } = fakeDb([{ fiscalYearLabel: '2083/84' }]);
    await startFiscalYear(db, { label: '2084/85', reason: 'New fiscal year' });
    expect(fakes.findMany).toHaveBeenCalledWith({
      orderBy: { id: 'desc' },
      take: 1,
      select: { fiscalYearLabel: true },
    });
    expect(fakes.create).toHaveBeenCalledTimes(2);
  });

  it.each(['2085/86', '2082/83'])(
    'refuses %s after 2083/84, which skips or goes back a year',
    async (label) => {
      const { db, fakes } = fakeDb([{ fiscalYearLabel: '2083/84' }]);
      await expect(startFiscalYear(db, { label, reason: 'Wrong year' })).rejects.toMatchObject({
        code: 'conflict',
        issues: [{ path: 'fiscal_year', message: 'not_next_fiscal_year' }],
      });
      expect(fakes.updateMany).not.toHaveBeenCalled();
      expect(fakes.create).not.toHaveBeenCalled();
    },
  );

  it('names the one year that can start, in a plain sentence', async () => {
    const { db } = fakeDb([{ fiscalYearLabel: '2083/84' }]);
    await expect(
      startFiscalYear(db, { label: '2085/86', reason: 'Wrong year' }),
    ).rejects.toMatchObject({
      message: 'Only 2084/85 can be started: it is the year after 2083/84, the latest one started.',
    });
  });

  it('refuses a year already started', async () => {
    const { db, fakes } = fakeDb([{ fiscalYearLabel: '2083/84' }]);
    await expect(startFiscalYear(db, { label: '2083/84', reason: 'Again' })).rejects.toMatchObject({
      issues: [{ path: 'fiscal_year', message: 'already_started' }],
    });
    expect(fakes.updateMany).not.toHaveBeenCalled();
  });
});

describe('takeNextPlatformNumber', () => {
  it('gives the number before the increment, so the first is 000001', async () => {
    const { db, fakes } = fakeDb([{ id: 's1', fiscalYearLabel: '2083/84' }]);
    await expect(takeNextPlatformNumber(db, 'invoice')).resolves.toEqual({
      number: 'AOS-2083/84-000001',
      fiscalYearLabel: '2083/84',
    });
    expect(fakes.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { nextNumber: { increment: 1 } } }),
    );
  });

  it('numbers credit notes in their own series', async () => {
    const { db } = fakeDb([{ id: 's2', fiscalYearLabel: '2083/84' }]);
    await expect(takeNextPlatformNumber(db, 'credit_note')).resolves.toMatchObject({
      number: 'AOS-CN-2083/84-000001',
    });
  });

  it('refuses with no current fiscal year', async () => {
    const { db } = fakeDb([]);
    await expect(takeNextPlatformNumber(db, 'invoice')).rejects.toMatchObject({
      issues: [{ path: 'fiscal_year', message: 'no_current_fiscal_year' }],
    });
  });

  it('refuses when two years are current at once', async () => {
    const { db, fakes } = fakeDb([
      { id: 's1', fiscalYearLabel: '2082/83' },
      { id: 's2', fiscalYearLabel: '2083/84' },
    ]);
    await expect(takeNextPlatformNumber(db, 'invoice')).rejects.toMatchObject({
      issues: [{ path: 'fiscal_year', message: 'several_current' }],
    });
    expect(fakes.update).not.toHaveBeenCalled();
  });
});
