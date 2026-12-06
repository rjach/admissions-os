import { describe, expect, it, vi } from 'vitest';
import type { AdminTransaction } from '../../platform/db/admin-client';
import { changePlan, extendPilot, setCustomPrice } from './admin-billing.service';
import { dateOnly } from './billing-dates';

const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const NOW = dateOnly('2027-01-10');
const context = { organisationId: ORG, staffId: 'dddddddddddddddddddddddd', now: NOW };

function fakeDb(
  subscription: Record<string, unknown> | null,
  plan: Record<string, unknown> | null = null,
) {
  const db = {
    subscription: {
      findFirst: vi.fn().mockResolvedValue(subscription),
      update: vi.fn().mockResolvedValue({ id: 's1' }),
    },
    plan: { findUnique: vi.fn().mockResolvedValue(plan) },
    planChange: { create: vi.fn().mockResolvedValue({ id: 'pc1' }) },
  };
  return { db: db as unknown as AdminTransaction, fakes: db };
}

const pilot = {
  id: 's1',
  planCode: 'np-office-monthly',
  status: 'pilot',
  billingRail: 'npr',
  nextBillingDate: dateOnly('2027-02-09'),
  pilotEndsAt: dateOnly('2027-02-09'),
};
const growth = { code: 'np-growth-monthly', currency: 'NPR', interval: 'month', active: true };

describe('changePlan', () => {
  it('refuses the plan already in force', async () => {
    const { db } = fakeDb(pilot, { ...growth, code: 'np-office-monthly' });
    await expect(
      changePlan(
        db,
        { planCode: 'np-office-monthly', effect: 'now', reason: 'Same plan' },
        context,
      ),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('refuses a plan in the other rail currency', async () => {
    const { db } = fakeDb(pilot, { ...growth, currency: 'USD' });
    await expect(
      changePlan(
        db,
        { planCode: 'np-growth-monthly', effect: 'now', reason: 'Wrong rail' },
        context,
      ),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('refuses a retired plan as not found', async () => {
    const { db } = fakeDb(pilot, { ...growth, active: false });
    await expect(
      changePlan(db, { planCode: 'np-growth-monthly', effect: 'now', reason: 'Retired' }, context),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('answers not_found when the organisation has no subscription', async () => {
    const { db } = fakeDb(null, growth);
    await expect(
      changePlan(db, { planCode: 'np-growth-monthly', effect: 'now', reason: 'Missing' }, context),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('records a change for the next billing date as pending, effective that day', async () => {
    const { db, fakes } = fakeDb(pilot, growth);
    await changePlan(
      db,
      { planCode: 'np-growth-monthly', effect: 'next_billing_date', reason: 'At renewal' },
      context,
    );
    expect(fakes.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { pendingPlanCode: 'np-growth-monthly' } }),
    );
    expect(fakes.planChange.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ effectiveFrom: pilot.nextBillingDate }) as unknown,
      }),
    );
  });
});

describe('setCustomPrice', () => {
  it.each(['2027-01-10', '2026-12-31'])(
    'refuses the end date %s, which is not in the future',
    async (endsOn) => {
      const { db } = fakeDb(pilot);
      await expect(
        setCustomPrice(db, { priceMinorUnits: 600000, endsOn, reason: 'Partner terms' }, context),
      ).rejects.toMatchObject({ code: 'invalid_input' });
    },
  );
});

describe('extendPilot', () => {
  it('refuses an organisation that is not on a pilot', async () => {
    const { db } = fakeDb({ ...pilot, status: 'active' });
    await expect(
      extendPilot(db, { pilotEndsOn: '2027-03-01', reason: 'More time' }, context),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it.each(['2027-02-09', '2027-02-01'])(
    'refuses %s, which is not later than the current end',
    async (pilotEndsOn) => {
      const { db } = fakeDb(pilot);
      await expect(
        extendPilot(db, { pilotEndsOn, reason: 'More time' }, context),
      ).rejects.toMatchObject({
        code: 'invalid_input',
      });
    },
  );

  it('moves the first invoice with the pilot end', async () => {
    const { db, fakes } = fakeDb(pilot);
    await extendPilot(db, { pilotEndsOn: '2027-03-01', reason: 'More time' }, context);
    expect(fakes.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { pilotEndsAt: dateOnly('2027-03-01'), nextBillingDate: dateOnly('2027-03-01') },
      }),
    );
  });
});
