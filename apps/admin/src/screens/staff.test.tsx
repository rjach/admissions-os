import { openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, NEVER, ownerSession, renderApp } from '@/test/render-app';
import { page, STAFF_ID, staffMember } from '@/test/synthetic/fixtures';

const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };
/** Opens the row menu for an admin and chooses one of its items. */
async function manage(memberName: string, item: string) {
  openMenu(await screen.findByRole('button', { name: `Manage ${memberName}` }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
  return within(await screen.findByRole(item === 'Deactivate' ? 'alertdialog' : 'dialog'));
}

const listed = { ...signedIn, 'GET /admin/staff': { body: page([staffMember]) } };

describe('admin users screen', () => {
  it('shows the loading state while admin users load', async () => {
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
    expect(screen.getByRole('img', { name: 'Two-factor on' })).toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('button', { name: 'Invite admin' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Email'), {
      target: { value: 'new@synthetic.invalid' },
    });
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Synthetic New' } });
    fireEvent.click(dialog.getByRole('checkbox', { name: /Support/ }));
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'New support hire' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Create invite link' }));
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
    const confirm = await manage('Synthetic Support', 'Deactivate');
    expect(changes()).toEqual([]);
    fireEvent.change(confirm.getByLabelText('Reason'), { target: { value: 'Left the company' } });
    fireEvent.click(confirm.getByRole('button', { name: 'Deactivate and sign out' }));
    await waitFor(() => {
      expect(changes()).toEqual([
        expect.objectContaining({
          path: `/admin/staff/${STAFF_ID}/deactivate`,
          body: { reason: 'Left the company' },
        }),
      ]);
    });
  });

  it('shows the API refusal when a role change is refused', async () => {
    renderApp('/staff', {
      ...listed,
      [`POST /admin/staff/${STAFF_ID}/roles`]: apiError(409, 'conflict', {
        message: 'The platform must keep at least one owner',
      }),
    });
    const dialog = await manage('Synthetic Support', 'Change roles');
    fireEvent.click(dialog.getByRole('checkbox', { name: /Finance/ }));
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Role review' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save roles' }));
    expect(
      await dialog.findByText('The platform must keep at least one owner'),
    ).toBeInTheDocument();
  });

  it('offers no way to change your own access', async () => {
    renderApp('/staff', {
      ...signedIn,
      'GET /admin/staff': {
        body: page([{ ...staffMember, id: ownerSession.staff.id, name: 'Synthetic Owner' }]),
      },
    });
    expect(await screen.findByText('Synthetic Owner')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Manage Synthetic Owner' }),
    ).not.toBeInTheDocument();
  });
});
