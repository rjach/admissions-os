import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  EMPTY_TODAY,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  sessionAs,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { BOARD, COMPLIANCE_LOOKUPS } from '@/test/synthetic-compliance';
import { first, illustrationIn, page } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };
const ALL_PLACES = ['Status', 'Licences', 'Staff register', 'Grievances', 'Reports', 'Audit log'];

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Routes = {}, session = OWNER_SESSION): Routes {
  return {
    'GET /auth/session': ok(session),
    'GET /today': ok(EMPTY_TODAY),
    ...COMPLIANCE_LOOKUPS,
    ...overrides,
  };
}

function stateOf(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

describe('/compliance', () => {
  it('lists each check with its count, explanation and where to act', async () => {
    fakeApi(routes());
    renderApp('/compliance');
    const checks = await screen.findByRole('list', { name: 'Checks' }, FIRST_RENDER_WAIT);
    const invoices = first(
      within(checks)
        .getAllByRole('listitem')
        .filter((row) => row.textContent.includes('Invoices outstanding for more than 30 days')),
    );
    expect(within(invoices).getByText('2')).toBeInTheDocument();
    expect(within(invoices).getByText('INV-000001, INV-000002')).toBeInTheDocument();
    expect(within(invoices).getByRole('link', { name: 'Open invoices' })).toHaveAttribute(
      'href',
      '/fees',
    );
    expect(within(checks).getByText('No complaint is open.')).toBeInTheDocument();
  });

  it('shows each office’s licence and deposit with dates', async () => {
    fakeApi(routes());
    renderApp('/compliance');
    const offices = await screen.findByRole('list', { name: 'Offices' }, FIRST_RENDER_WAIT);
    expect(within(offices).getByText('Expiring soon')).toBeInTheDocument();
    expect(within(offices).getByText('Until 31 Jan 2027')).toBeInTheDocument();
    expect(within(offices).getByText('Not recorded')).toBeInTheDocument();
  });

  it('never calls the organisation compliant or approved', async () => {
    fakeApi(routes());
    renderApp('/compliance');
    await screen.findByRole('list', { name: 'Checks' }, FIRST_RENDER_WAIT);
    const main = first(screen.getAllByRole('main'));
    expect(main.textContent).not.toMatch(/\bcompliant\b/i);
    expect(main.textContent).not.toMatch(/approved by/i);
  });

  it('shows the last saved report to the owner', async () => {
    fakeApi(routes());
    renderApp('/compliance');
    expect(
      await screen.findByText(
        'Quarterly report, 17 Jul 2026 to 17 Oct 2026',
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Not marked submitted')).toBeInTheDocument();
  });

  it('says no report is saved yet, with a picture', async () => {
    fakeApi(routes({ 'GET /compliance/reports?limit=1': page([]) }));
    renderApp('/compliance');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No report saved yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('does not ask a branch manager’s browser for reports', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'branch_manager' })));
    renderApp('/compliance');
    await screen.findByRole('list', { name: 'Checks' }, FIRST_RENDER_WAIT);
    expect(screen.queryByText('Last saved report')).not.toBeInTheDocument();
    expect(api.callsTo('GET /compliance/reports?limit=1')).toHaveLength(0);
  });

  it('says when there are no open offices, with a picture', async () => {
    fakeApi(routes({ 'GET /compliance/board': ok({ ...BOARD, branches: [] }) }));
    renderApp('/compliance');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No open offices' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('shows the loading state while the board loads', async () => {
    fakeApi(routes({ 'GET /compliance/board': 'never' }));
    renderApp('/compliance');
    expect(
      await screen.findByRole(
        'status',
        { name: 'Loading the compliance status' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('shows an error with a retry, never the server’s words', async () => {
    fakeApi(routes({ 'GET /compliance/board': apiError('internal') }));
    renderApp('/compliance');
    const heading = await screen.findByRole(
      'heading',
      { name: 'Something went wrong' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('tells a counsellor they have no access, without asking the API', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'counsellor' })));
    renderApp('/compliance');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /compliance/board')).toHaveLength(0);
  });

  it.each([
    ['owner', ['Status', 'Licences', 'Staff register', 'Grievances', 'Reports', 'Audit log']],
    ['branch_manager', ['Status', 'Licences', 'Staff register', 'Grievances']],
    ['front_desk', ['Grievances']],
  ] as const)('shows the compliance places a %s may use', async (role, places) => {
    fakeApi(routes({}, sessionAs({ role })));
    renderApp('/today');
    await screen.findByRole('heading', { level: 1 }, FIRST_RENDER_WAIT);
    const nav = first(screen.getAllByRole('navigation', { name: 'Workspace' }));
    const shown = ALL_PLACES.filter(
      (place) => within(nav).queryByRole('link', { name: place }) !== null,
    );
    expect(shown).toEqual(places);
  });
});
