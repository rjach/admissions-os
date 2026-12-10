import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { studentFeesOf } from '@/test/synthetic-fees';
import { illustrationIn, LOOKUPS, STUDENT, STUDENT_ID } from '@/test/synthetic-records';

const PATH = `/students/${STUDENT_ID}`;
const FEES = `GET /students/${STUDENT_ID}/fees`;
const FIRST_RENDER_WAIT = { timeout: 3000 };

function routes(overrides: Record<string, unknown> = {}, session = OWNER_SESSION) {
  return {
    'GET /auth/session': ok(session),
    ...LOOKUPS,
    [`GET ${PATH}`]: ok(STUDENT),
    [FEES]: ok(studentFeesOf()),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('student money tab', () => {
  it('shows the fees read-only and links to Fees for actions', async () => {
    fakeApi(routes());
    renderApp(`${PATH}/money`);
    await screen.findByRole('list', { name: 'Invoices' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: 'Manage INV-000001' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Fees' })).toHaveAttribute(
      'href',
      `/fees/students/${STUDENT_ID}`,
    );
  });

  it('shows a counsellor the fees with no way to act', async () => {
    fakeApi(routes({}, sessionAs({ role: 'counsellor' })));
    renderApp(`${PATH}/money`);
    await screen.findByRole('list', { name: 'Invoices' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('link', { name: 'Open in Fees' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Manage (INV|RCT)-/ })).not.toBeInTheDocument();
  });

  it('says what appears when there are no fees, with a picture', async () => {
    fakeApi(routes({ [FEES]: ok(studentFeesOf({ invoices: [], receipts: [] })) }));
    renderApp(`${PATH}/money`);
    const heading = await screen.findByRole('heading', { name: 'No fees yet' }, FIRST_RENDER_WAIT);
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows the error state with a retry', async () => {
    fakeApi(routes({ [FEES]: apiError('internal') }));
    renderApp(`${PATH}/money`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'Something went wrong' },
      FIRST_RENDER_WAIT,
    );
    const state = heading.closest<HTMLElement>('[role="status"]');
    if (!state) throw new Error('The heading is not inside an empty state');
    expect(within(state).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('tells a documentation officer the tab is not theirs', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'documentation_officer' })));
    renderApp(`${PATH}/money`);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo(FEES)).toHaveLength(0);
  });
});
