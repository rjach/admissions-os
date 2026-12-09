import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { financeSession, ownerSession, renderApp, supportSession } from '@/test/render-app';
import { page } from '@/test/synthetic/fixtures';

const placesFor = async (session: unknown) => {
  renderApp('/tenants', {
    'GET /admin/auth/session': { body: session },
    'GET /admin/tenants': { body: page([]) },
  });
  await screen.findByRole('heading', { level: 1, name: 'Tenants' });
  return within(screen.getByRole('navigation', { name: 'Admin' }))
    .getAllByRole('link')
    .map((link) => link.textContent);
};

describe('admin navigation', () => {
  it.each([
    [ownerSession, ['Invoices', 'Fiscal years', 'Data requests'], []],
    [financeSession, ['Invoices', 'Fiscal years'], ['Data requests', 'Feature flags']],
    [supportSession, ['Data requests', 'Feature flags'], ['Invoices', 'Fiscal years']],
  ])('shows only the places a role may open: %#', async (session, shown, hidden) => {
    const places = await placesFor(session);
    for (const place of shown) expect(places).toContain(place);
    for (const place of hidden) expect(places).not.toContain(place);
  });
});
