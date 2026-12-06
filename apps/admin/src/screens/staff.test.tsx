import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, NEVER, ownerSession, press, renderApp } from '@/test/render-app';
import { page, STAFF_ID, staffMember } from '@/test/synthetic/fixtures';

const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };
/** The reason box of the open Manage panel, not the one in the invite form. */
function manageReason(): HTMLElement {
  const inviteForm = screen.getByRole('region', { name: 'Invite an admin' });
  const reason = screen
    .getAllByLabelText('Reason')
    .find((element) => !inviteForm.contains(element));
  if (!reason) throw new Error('The Manage panel is not open');
  return reason;
}

const listed = { ...signedIn, 'GET /admin/staff': { body: page([staffMember]) } };

describe('admin users screen', () => {
  it('shows a skeleton while admin users load', async () => {
    renderApp('/staff', { ...signedIn, 'GET /admin/staff': NEVER });
    expect(await screen.findByLabelText('Loading admin users')).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    renderApp('/staff', { ...signedIn, 'GET /admin/staff': { body: page([]) } });
    expect(await screen.findByRole('heading', { name: 'No admin users' })).toBeInTheDocument();
  });

  it('shows no access when the API refuses the role', async () => {
    renderApp('/staff', { ...signedIn, 'GET /admin/staff': apiError(403, 'forbidden') });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('lists roles and two-factor state', async () => {
    renderApp('/staff', listed);
    expect(await screen.findByText('Synthetic Support')).toBeInTheDocument();
    expect(screen.getByText('Two-factor on')).toBeInTheDocument();
  });

  it('invites an admin and shows the link once', async () => {
    const { changes } = renderApp('/staff', {
      ...listed,
      'POST /admin/staff/invite': {
        body: {
          staffId: 'a00000000000000000000009',
          inviteUrl: 'http://localhost:8081/accept-invite#token=synthetic',
        },
      },
    });
    await screen.findByText('Synthetic Support');
    const form = within(screen.getByRole('region', { name: 'Invite an admin' }));
    fireEvent.change(form.getByLabelText('Email'), {
      target: { value: 'new@synthetic.invalid' },
    });
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Synthetic New' } });
    fireEvent.click(form.getByRole('checkbox', { name: 'Support' }));
    fireEvent.change(form.getByLabelText('Reason'), { target: { value: 'New support hire' } });
    fireEvent.click(form.getByRole('button', { name: 'Invite' }));
    expect(
      await screen.findByText('http://localhost:8081/accept-invite#token=synthetic'),
    ).toBeInTheDocument();
    expect(changes()[0]?.body).toEqual({
      email: 'new@synthetic.invalid',
      name: 'Synthetic New',
      roles: ['support'],
      reason: 'New support hire',
    });
  });

  it('asks to confirm, then deactivates with a reason', async () => {
    const { changes } = renderApp('/staff', {
      ...listed,
      [`POST /admin/staff/${STAFF_ID}/deactivate`]: { body: { staffId: STAFF_ID } },
    });
    await screen.findByText('Synthetic Support');
    press('Manage');
    press('Deactivate');
    fireEvent.change(manageReason(), { target: { value: 'Left the company' } });
    press('Deactivate and sign out everywhere');
    await screen.findByRole('button', { name: 'Manage' });
    expect(changes()).toEqual([
      expect.objectContaining({
        path: `/admin/staff/${STAFF_ID}/deactivate`,
        body: { reason: 'Left the company' },
      }),
    ]);
  });

  it('shows the refusal when an owner would remove their own owner role', async () => {
    renderApp('/staff', {
      ...listed,
      [`POST /admin/staff/${STAFF_ID}/roles`]: apiError(409, 'conflict', {
        message: 'You cannot remove your own owner role',
      }),
    });
    await screen.findByText('Synthetic Support');
    press('Manage');
    fireEvent.change(manageReason(), { target: { value: 'Role review' } });
    press('Save roles');
    expect(await screen.findByText('You cannot remove your own owner role')).toBeInTheDocument();
  });
});
