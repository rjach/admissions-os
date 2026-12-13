import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { pickFromCombobox } from '@aos/ui/test';
import { apiError, NEVER, ownerSession, renderApp } from '@/test/render-app';
import { auditEvent, page, STAFF_ID, staffMember } from '@/test/synthetic/fixtures';

const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };

describe('admin audit screen', () => {
  it('shows the loading state while the log loads', async () => {
    renderApp('/audit', { ...signedIn, 'GET /admin/audit': NEVER });
    expect(await screen.findByLabelText('Loading the admin audit log')).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    renderApp('/audit', { ...signedIn, 'GET /admin/audit': { body: page([]) } });
    expect(await screen.findByRole('heading', { name: 'No actions yet' })).toBeInTheDocument();
  });

  it('shows the error state with the support reference', async () => {
    renderApp('/audit', { ...signedIn, 'GET /admin/audit': apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('lists each action with its reason, and offers no way to change it', async () => {
    renderApp('/audit', { ...signedIn, 'GET /admin/audit': { body: page([auditEvent]) } });
    expect(await screen.findByText('plan.change')).toBeInTheDocument();
    expect(screen.getByText(/Upgrade agreed by phone/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete|edit/i })).not.toBeInTheDocument();
  });

  it('filters by an action chosen from the list', async () => {
    const { sent } = renderApp('/audit', {
      ...signedIn,
      'GET /admin/audit': (request) => ({
        body: page(request.search.includes('action=') ? [] : [auditEvent]),
      }),
    });
    await screen.findByText('plan.change');
    await pickFromCombobox(
      screen.getByRole('combobox', { name: 'Filter by action' }),
      /Set a feature flag/,
      'flag',
    );
    expect(await screen.findByRole('heading', { name: 'No actions match' })).toBeInTheDocument();
    expect(sent.some((request) => request.search === '?action=flag.set')).toBe(true);
  });

  it('filters by an admin picked by name, without typing an ID', async () => {
    const { sent } = renderApp('/audit', {
      ...signedIn,
      'GET /admin/staff': { body: page([staffMember]) },
      'GET /admin/audit': { body: page([auditEvent]) },
    });
    await screen.findByText('plan.change');
    await pickFromCombobox(
      screen.getByRole('combobox', { name: 'Filter by admin' }),
      /Synthetic Support/,
    );
    await waitFor(() => {
      expect(sent.some((request) => request.search === `?staffId=${STAFF_ID}`)).toBe(true);
    });
  });
});
