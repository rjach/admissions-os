import { chooseOption } from '@aos/ui/test';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { BRANCH_ID, LEAD, LEAD_ID, LOOKUPS, page } from '@/test/synthetic-records';

const SESSION = { 'GET /auth/session': ok(OWNER_SESSION), ...LOOKUPS };
const OPEN_LEAD = {
  [`GET /leads/${LEAD_ID}`]: ok(LEAD),
  [`GET /leads/${LEAD_ID}/notes`]: page([]),
  [`GET /tasks?leadId=${LEAD_ID}&state=open`]: page([]),
};

async function fillTheEnquiry() {
  fireEvent.change(await screen.findByLabelText('Full name'), {
    target: { value: 'Synthetic Enquirer' },
  });
  fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+977 000 000 0000' } });
  await chooseOption(screen.getByLabelText('Branch'), 'Synthetic Town Office');
}

describe('new enquiry screen', () => {
  it('records a walk-in and opens the new lead', async () => {
    const api = fakeApi({
      ...SESSION,
      ...OPEN_LEAD,
      'POST /leads': ok({ leadId: LEAD_ID, created: true, visible: true }),
    });
    const { router } = renderApp('/leads/new');
    await fillTheEnquiry();
    fireEvent.click(screen.getByRole('button', { name: 'Record enquiry' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Synthetic Enquirer' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/leads/${LEAD_ID}`);
    expect(api.callsTo('POST /leads')[0]?.body).toEqual({
      fullName: 'Synthetic Enquirer',
      phone: '+977 000 000 0000',
      source: 'walk_in',
      branchId: BRANCH_ID,
      destinationCountry: 'AU',
    });
  });

  it('ties errors to their fields and sends nothing', async () => {
    const api = fakeApi(SESSION);
    renderApp('/leads/new');
    fireEvent.click(await screen.findByRole('button', { name: 'Record enquiry' }));
    expect(screen.getByLabelText('Full name')).toHaveAccessibleDescription('Enter their name.');
    expect(screen.getByLabelText('Branch')).toHaveAccessibleDescription(
      'Choose the branch that took the enquiry.',
    );
    expect(api.callsTo('POST /leads')).toHaveLength(0);
  });

  it('says so when the number belongs to a lead the person cannot open', async () => {
    fakeApi({ ...SESSION, 'POST /leads': ok({ leadId: LEAD_ID, created: false, visible: false }) });
    const { router } = renderApp('/leads/new');
    await fillTheEnquiry();
    fireEvent.click(screen.getByRole('button', { name: 'Record enquiry' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'already belongs to an enquiry that you cannot open',
    );
    expect(router.state.location.pathname).toBe('/leads/new');
  });

  it('explains a refused branch in plain words', async () => {
    fakeApi({ ...SESSION, 'POST /leads': apiError('not_found') });
    renderApp('/leads/new');
    await fillTheEnquiry();
    fireEvent.click(screen.getByRole('button', { name: 'Record enquiry' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not work in that branch');
  });

  it('shows the no-access state to finance', async () => {
    fakeApi({ 'GET /auth/session': ok(sessionAs({ role: 'finance' })) });
    renderApp('/leads/new');
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });
});
