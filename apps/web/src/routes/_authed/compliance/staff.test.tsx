import { openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { COMPLIANCE_LOOKUPS, QUALIFICATION_ID, STAFF } from '@/test/synthetic-compliance';
import { COUNSELLOR_ID, first, illustrationIn, page } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Routes = {}, session = OWNER_SESSION): Routes {
  return {
    'GET /auth/session': ok(session),
    ...COMPLIANCE_LOOKUPS,
    'GET /compliance/staff': page(STAFF),
    ...overrides,
  };
}

function rowOf(name: string): HTMLElement {
  const list = screen.getByRole('list', { name: 'Staff register' });
  return first(
    within(list)
      .getAllByRole('listitem')
      .filter((item) => item.parentElement === list && item.textContent.includes(name)),
  );
}

describe('/compliance/staff', () => {
  it('marks a counsellor with students and no record, and lists the records of others', async () => {
    fakeApi(routes());
    renderApp('/compliance/staff');
    await screen.findByRole('list', { name: 'Staff register' }, FIRST_RENDER_WAIT);
    const counsellor = rowOf('Synthetic Counsellor');
    expect(within(counsellor).getByText('No qualification record')).toBeInTheDocument();
    expect(within(counsellor).getByText('4 active students')).toBeInTheDocument();
    const owner = rowOf('Synthetic Owner');
    expect(within(owner).queryByText('No qualification record')).not.toBeInTheDocument();
    expect(within(owner).getByText('Synthetic Degree of Arts')).toBeInTheDocument();
  });

  it('adds a degree for a colleague', async () => {
    const api = fakeApi(
      routes({
        [`POST /compliance/staff/${COUNSELLOR_ID}/qualifications`]: ok({
          qualificationId: QUALIFICATION_ID,
        }),
      }),
    );
    renderApp('/compliance/staff');
    await screen.findByRole('list', { name: 'Staff register' }, FIRST_RENDER_WAIT);
    fireEvent.click(
      within(rowOf('Synthetic Counsellor')).getByRole('button', { name: 'Add record' }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Degree'), {
      target: { value: 'Synthetic Bachelor' },
    });
    fireEvent.change(within(dialog).getByLabelText('Institution'), {
      target: { value: 'Synthetic College' },
    });
    fireEvent.change(within(dialog).getByLabelText('Year awarded'), { target: { value: '2018' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add record' }));
    await waitFor(() =>
      expect(
        api.callsTo(`POST /compliance/staff/${COUNSELLOR_ID}/qualifications`)[0]?.body,
      ).toEqual({
        kind: 'degree',
        name: 'Synthetic Bachelor',
        institution: 'Synthetic College',
        year: 2018,
      }),
    );
    expect(await screen.findByText('Record added')).toBeInTheDocument();
  });

  it('refuses a year that cannot be right before sending', async () => {
    const api = fakeApi(routes());
    renderApp('/compliance/staff');
    await screen.findByRole('list', { name: 'Staff register' }, FIRST_RENDER_WAIT);
    fireEvent.click(
      within(rowOf('Synthetic Counsellor')).getByRole('button', { name: 'Add record' }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Year awarded'), { target: { value: '18' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add record' }));
    expect(
      await within(dialog).findByText('Write the year it was awarded, such as 2018.'),
    ).toBeInTheDocument();
    expect(api.calls.filter((call) => call.method === 'POST')).toHaveLength(0);
  });

  it('removes a record after asking', async () => {
    const api = fakeApi(
      routes({
        [`DELETE /compliance/qualifications/${QUALIFICATION_ID}`]: ok({
          qualificationId: QUALIFICATION_ID,
        }),
      }),
    );
    renderApp('/compliance/staff');
    await screen.findByRole('list', { name: 'Staff register' }, FIRST_RENDER_WAIT);
    openMenu(screen.getByRole('button', { name: 'Manage Synthetic Degree of Arts' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove record' }));
    await waitFor(() =>
      expect(api.callsTo(`DELETE /compliance/qualifications/${QUALIFICATION_ID}`)).toHaveLength(1),
    );
  });

  it('lets a branch manager keep the register', async () => {
    fakeApi(routes({}, sessionAs({ role: 'branch_manager' })));
    renderApp('/compliance/staff');
    await screen.findByRole('list', { name: 'Staff register' }, FIRST_RENDER_WAIT);
    expect(screen.getAllByRole('button', { name: 'Add record' }).length).toBeGreaterThan(0);
  });

  it('says what appears here when nobody is on the register, with a picture', async () => {
    fakeApi(routes({ 'GET /compliance/staff': page([]) }));
    renderApp('/compliance/staff');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No colleagues yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows an error with a retry', async () => {
    fakeApi(routes({ 'GET /compliance/staff': apiError('internal') }));
    renderApp('/compliance/staff');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows the loading state while the register loads', async () => {
    fakeApi(routes({ 'GET /compliance/staff': 'never' }));
    renderApp('/compliance/staff');
    expect(
      await screen.findByRole('status', { name: 'Loading the staff register' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('tells a counsellor they have no access', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'counsellor' })));
    renderApp('/compliance/staff');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /compliance/staff')).toHaveLength(0);
  });
});
