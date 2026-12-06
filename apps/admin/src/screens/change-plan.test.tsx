import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, NEVER, ownerSession, renderApp, supportSession } from '@/test/render-app';
import { ORG_ID, plans, tenantDetail } from '@/test/synthetic/fixtures';

const path = `/tenants/${ORG_ID}/plan`;
const api = {
  'GET /admin/auth/session': { body: ownerSession },
  [`GET /admin/tenants/${ORG_ID}`]: { body: tenantDetail },
  'GET /admin/plans': { body: plans },
};

const region = (name: string) => screen.getByRole('region', { name });
const change = (element: HTMLElement, value: string) => {
  fireEvent.change(element, { target: { value } });
};

describe('change plan screen', () => {
  it('shows a skeleton while the plan loads', async () => {
    renderApp(path, { ...api, 'GET /admin/plans': NEVER });
    expect(await screen.findByLabelText('Loading plan')).toBeInTheDocument();
  });

  it('shows the error state when the tenant fails to load', async () => {
    renderApp(path, { ...api, [`GET /admin/tenants/${ORG_ID}`]: apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('refuses the screen to a role without plan.change', async () => {
    renderApp(path, { ...api, 'GET /admin/auth/session': { body: supportSession } });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('offers other plans in the same currency only', async () => {
    renderApp(path, api);
    await screen.findByRole('heading', { name: 'Plan and price: Synthetic Consultancy' });
    const choices = within(region('Change plan'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(choices.some((text) => text.startsWith('Growth'))).toBe(true);
    expect(choices.some((text) => text.startsWith('Office,'))).toBe(false);
    expect(choices.some((text) => text.startsWith('Office (USD)'))).toBe(false);
  });

  it('needs a reason before a plan change is sent', async () => {
    const { changes } = renderApp(path, api);
    await screen.findByRole('heading', { name: 'Plan and price: Synthetic Consultancy' });
    const form = within(region('Change plan'));
    change(form.getByLabelText('New plan'), 'np-growth-monthly');
    fireEvent.click(form.getByRole('button', { name: 'Change plan' }));
    expect(await form.findByText(/Write why/)).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('changes the plan and says the tenant will see it', async () => {
    const { changes } = renderApp(path, {
      ...api,
      [`POST /admin/tenants/${ORG_ID}/plan`]: {
        body: { organisationId: ORG_ID, planChangeId: 'd00000000000000000000002' },
      },
    });
    await screen.findByRole('heading', { name: 'Plan and price: Synthetic Consultancy' });
    const form = within(region('Change plan'));
    change(form.getByLabelText('New plan'), 'np-growth-monthly');
    change(form.getByLabelText('Takes effect'), 'now');
    change(form.getByLabelText('Reason'), 'Upgrade agreed by phone');
    fireEvent.click(form.getByRole('button', { name: 'Change plan' }));
    expect(await form.findByRole('status')).toHaveTextContent('Admissions OS support');
    expect(changes()[0]).toMatchObject({
      path: `/admin/tenants/${ORG_ID}/plan`,
      body: { planCode: 'np-growth-monthly', effect: 'now', reason: 'Upgrade agreed by phone' },
    });
  });

  it('sets a custom price in minor units with an end date', async () => {
    const { changes } = renderApp(path, {
      ...api,
      [`POST /admin/tenants/${ORG_ID}/custom-price`]: {
        body: { organisationId: ORG_ID, planChangeId: 'd00000000000000000000003' },
      },
    });
    await screen.findByRole('heading', { name: 'Plan and price: Synthetic Consultancy' });
    const form = within(region('Custom price'));
    change(form.getByLabelText('Price per branch per month, NPR'), '9000');
    change(form.getByLabelText('Ends on'), '2099-06-30');
    change(form.getByLabelText('Reason'), 'Launch partner discount');
    fireEvent.click(form.getByRole('button', { name: 'Set custom price' }));
    expect(await form.findByRole('status')).toBeInTheDocument();
    expect(changes()[0]?.body).toEqual({
      priceMinorUnits: 900000,
      endsOn: '2099-06-30',
      reason: 'Launch partner discount',
    });
  });

  it('shows a date problem the API reports on the pilot form', async () => {
    renderApp(path, {
      ...api,
      [`POST /admin/tenants/${ORG_ID}/extend-pilot`]: apiError(400, 'invalid_input', {
        message: 'Check the highlighted fields',
        issues: [
          {
            path: 'body.pilotEndsOn',
            message: 'The new end date must be later than the current one',
          },
        ],
      }),
    });
    await screen.findByRole('heading', { name: 'Plan and price: Synthetic Consultancy' });
    const form = within(region('Extend pilot'));
    change(form.getByLabelText('Pilot now ends on'), '2027-01-01');
    change(form.getByLabelText('Reason'), 'More time to onboard');
    fireEvent.click(form.getByRole('button', { name: 'Extend pilot' }));
    expect(
      await form.findByText('The new end date must be later than the current one'),
    ).toBeInTheDocument();
  });
});
