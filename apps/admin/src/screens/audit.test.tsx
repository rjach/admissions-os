import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fill, NEVER, ownerSession, press, renderApp } from '@/test/render-app';
import { auditEvent, page } from '@/test/synthetic/fixtures';

const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };

describe('admin audit screen', () => {
  it('shows a skeleton while the log loads', async () => {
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

  it('filters by action', async () => {
    const { sent } = renderApp('/audit', {
      ...signedIn,
      'GET /admin/audit': (request) => ({
        body: page(request.search.includes('action=') ? [] : [auditEvent]),
      }),
    });
    await screen.findByText('plan.change');
    fill('Action', 'flag.set');
    press(/Filter|Apply|Show/);
    expect(await screen.findByRole('heading', { name: 'No actions match' })).toBeInTheDocument();
    expect(sent.some((request) => request.search === '?action=flag.set')).toBe(true);
  });

  it('refuses a malformed staff ID without asking the API', async () => {
    const { sent } = renderApp('/audit', {
      ...signedIn,
      'GET /admin/audit': { body: page([auditEvent]) },
    });
    await screen.findByText('plan.change');
    const before = sent.length;
    fill('Staff ID', 'not-an-id');
    press(/Filter|Apply|Show/);
    expect(await screen.findByText('A 24-character staff ID')).toBeInTheDocument();
    expect(sent.length).toBe(before);
  });
});
