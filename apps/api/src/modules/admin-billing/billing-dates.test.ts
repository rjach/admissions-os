import { describe, expect, it } from 'vitest';
import { addBillingInterval, dateOnly, firstBillingDate, planInForce } from './billing-dates';

describe('addBillingInterval', () => {
  it.each([
    ['2027-01-15', 'month', '2027-02-15'],
    ['2027-01-31', 'month', '2027-02-28'],
    ['2028-01-31', 'month', '2028-02-29'],
    ['2027-12-31', 'month', '2028-01-31'],
    ['2027-03-31', 'month', '2027-04-30'],
    ['2028-02-29', 'year', '2029-02-28'],
    ['2027-06-01', 'year', '2028-06-01'],
  ] as const)('%s plus one %s is %s', (from, interval, expected) => {
    expect(addBillingInterval(dateOnly(from), interval).toISOString().slice(0, 10)).toBe(expected);
  });
});

describe('firstBillingDate', () => {
  const start = dateOnly('2027-01-10');
  const pilotEnd = dateOnly('2027-02-09');
  const trialEnd = dateOnly('2027-01-24');

  it('is the end of a pilot', () => {
    expect(
      firstBillingDate(start, 'pilot', 'month', { trialEndsAt: null, pilotEndsAt: pilotEnd }),
    ).toEqual(pilotEnd);
  });

  it('is the end of a trial', () => {
    expect(
      firstBillingDate(start, 'trial', 'month', { trialEndsAt: trialEnd, pilotEndsAt: null }),
    ).toEqual(trialEnd);
  });

  it('is one interval later for a paid plan, ignoring stray end dates', () => {
    expect(
      firstBillingDate(start, 'active', 'month', { trialEndsAt: trialEnd, pilotEndsAt: pilotEnd }),
    ).toEqual(dateOnly('2027-02-10'));
  });
});

describe('planInForce', () => {
  const subscription = {
    planCode: 'np-growth-monthly',
    pendingPlanCode: 'np-office-monthly',
    nextBillingDate: dateOnly('2027-02-01'),
  };

  it('keeps the current plan before the next billing date', () => {
    expect(planInForce(subscription, dateOnly('2027-01-31'))).toBe('np-growth-monthly');
  });

  it('switches to the pending plan on the next billing date itself', () => {
    expect(planInForce(subscription, dateOnly('2027-02-01'))).toBe('np-office-monthly');
  });

  it('keeps the plan when nothing is pending', () => {
    expect(planInForce({ ...subscription, pendingPlanCode: null }, dateOnly('2030-01-01'))).toBe(
      'np-growth-monthly',
    );
  });
});
