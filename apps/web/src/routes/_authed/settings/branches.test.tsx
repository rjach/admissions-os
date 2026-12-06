import { openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { BRANCH_ID, BRANCHES, first, illustrationIn, page } from '@/test/synthetic-records';

describe('branches settings', () => {
  it('lists branches with their status', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /branches': ok(BRANCHES) });
    renderApp('/settings/branches');
    expect(await screen.findByText('Synthetic Town Office')).toBeInTheDocument();
    expect(screen.getAllByText('Open')).toHaveLength(2);
  });

  it('shows the empty state with its picture and the way to add one', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /branches': page([]) });
    renderApp('/settings/branches');
    const heading = await screen.findByRole('heading', { name: 'No branches yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getAllByRole('button', { name: 'Add a branch' }).length).toBeGreaterThan(0);
  });

  it('adds a branch', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /branches': page([]),
      'POST /branches': ok({ branchId: BRANCH_ID }),
    });
    renderApp('/settings/branches');
    fireEvent.click(first(await screen.findAllByRole('button', { name: 'Add a branch' })));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), {
      target: { value: 'Synthetic Town Office' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add branch' }));
    await waitFor(() => expect(api.callsTo('POST /branches')).toHaveLength(1));
    expect(api.callsTo('POST /branches')[0]?.body).toEqual({ name: 'Synthetic Town Office' });
  });

  it('closes a branch only after confirming, and explains a refusal', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /branches': ok(BRANCHES),
      [`POST /branches/${BRANCH_ID}/close`]: apiError('conflict'),
    });
    renderApp('/settings/branches');
    openMenu(await screen.findByRole('button', { name: 'Manage Synthetic Town Office' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Close branch' }));
    const confirmation = await screen.findByRole('alertdialog');
    expect(api.callsTo(`POST /branches/${BRANCH_ID}/close`)).toHaveLength(0);
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Close branch' }));
    expect(await within(confirmation).findByRole('alert')).toHaveTextContent(
      'Move them to another branch first.',
    );
  });

  it('shows the list without changes to a counsellor', async () => {
    fakeApi({
      'GET /auth/session': ok(sessionAs({ role: 'counsellor' })),
      'GET /branches': ok(BRANCHES),
    });
    renderApp('/settings/branches');
    await screen.findByText('Synthetic Town Office');
    expect(screen.queryByRole('button', { name: 'Add a branch' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Manage/ })).not.toBeInTheDocument();
  });
});
