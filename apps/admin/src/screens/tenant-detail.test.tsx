import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  fill,
  financeSession,
  NEVER,
  ownerSession,
  press,
  renderApp,
  supportSession,
} from '@/test/render-app';
import { ORG_ID, tenantDetail } from '@/test/synthetic/fixtures';

const path = `/tenants/${ORG_ID}`;
const detailKey = `GET /admin/tenants/${ORG_ID}`;
const signedIn = { 'GET /admin/auth/session': { body: ownerSession } };

describe('tenant detail screen', () => {
  it('shows the loading state while the tenant loads', async () => {
    renderApp(path, { ...signedIn, [detailKey]: NEVER });
    expect(await screen.findByLabelText('Loading tenant')).toBeInTheDocument();
  });

  it('shows not found for a tenant that does not exist', async () => {
    renderApp(path, { ...signedIn, [detailKey]: apiError(404, 'not_found') });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('shows the error state with the support reference', async () => {
    renderApp(path, { ...signedIn, [detailKey]: apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('shows the owner contact, plan, branches and plan history', async () => {
    renderApp(path, { ...signedIn, [detailKey]: { body: tenantDetail } });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Synthetic Consultancy' }),
    ).toBeInTheDocument();
    const owner = screen.getByRole('region', { name: 'Owner contact' });
    expect(owner).toHaveTextContent('owner@synthetic.invalid');
    expect(screen.getByRole('region', { name: 'Plan' })).toHaveTextContent('np-office-monthly');
    expect(screen.getByRole('region', { name: 'Plan' })).toHaveTextContent('Synthetic Office');
    expect(screen.getByRole('region', { name: 'Branches' })).toHaveTextContent('Main branch');
    expect(screen.getByRole('region', { name: 'Plan history' })).toHaveTextContent(
      'Signed pilot agreement',
    );
    expect(screen.getByRole('region', { name: 'Plan history' })).toHaveTextContent(
      'First plan Synthetic Office, from',
    );
    expect(screen.getByRole('region', { name: 'Plan history' })).not.toHaveTextContent(
      'np-office-monthly',
    );
    expect(
      within(screen.getByRole('region', { name: 'Feature flags for this tenant' })).getByText(
        'No tenant flags. Global flags apply.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Plan and price' })).toBeInTheDocument();
  });

  it.each([
    [1, '1 active member in total.'],
    [3, '3 active members in total.'],
  ])('counts %i active members in plain words', async (count, words) => {
    renderApp(path, {
      ...signedIn,
      [detailKey]: { body: { ...tenantDetail, activeMemberCount: count } },
    });
    const owner = await screen.findByRole('region', { name: 'Owner contact' });
    expect(owner).toHaveTextContent(words);
  });

  it('hides the plan action from a role that cannot change plans', async () => {
    renderApp(path, {
      'GET /admin/auth/session': { body: supportSession },
      [detailKey]: { body: tenantDetail },
    });
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Consultancy' });
    expect(screen.queryByRole('link', { name: 'Plan and price' })).not.toBeInTheDocument();
  });

  it('shows the tabs for billing and support access to the platform owner', async () => {
    renderApp(path, { ...signedIn, [detailKey]: { body: tenantDetail } });
    const tabs = await screen.findByRole('navigation', { name: 'Tenant views' });
    expect(within(tabs).getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(tabs).getByRole('link', { name: 'Billing' })).toBeInTheDocument();
    expect(within(tabs).getByRole('link', { name: 'Support access' })).toBeInTheDocument();
  });

  it('hides the billing tab and suspend from support', async () => {
    renderApp(path, {
      'GET /admin/auth/session': { body: supportSession },
      [detailKey]: { body: tenantDetail },
    });
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Consultancy' });
    expect(screen.queryByRole('link', { name: 'Billing' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspend' })).not.toBeInTheDocument();
  });

  it('says what suspension blocks and keeps, and needs a reason', async () => {
    const { changes } = renderApp(path, { ...signedIn, [detailKey]: { body: tenantDetail } });
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Consultancy' });
    press('Suspend');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Nothing is deleted');
    expect(dialog).toHaveTextContent('cannot add students, upload or send messages');
    expect(dialog).toHaveTextContent('Students keep their portal for reading');
    expect(dialog).not.toHaveTextContent('downloads');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Suspend tenant' }));
    expect(await within(dialog).findByText(/Write why/)).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('suspends with a reason, as finance', async () => {
    const { changes } = renderApp(path, {
      'GET /admin/auth/session': { body: financeSession },
      [detailKey]: { body: tenantDetail },
      [`POST /admin/tenants/${ORG_ID}/suspend`]: {
        body: { organisationId: ORG_ID, status: 'suspended' },
      },
    });
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Consultancy' });
    press('Suspend');
    fill('Reason', 'Invoice unpaid after reminders');
    press('Suspend tenant');
    expect(await screen.findByText('Synthetic Consultancy suspended')).toBeInTheDocument();
    expect(changes()[0]).toMatchObject({
      path: `/admin/tenants/${ORG_ID}/suspend`,
      body: { reason: 'Invoice unpaid after reminders' },
    });
  });

  it('offers restore for a suspended tenant and shows a conflict plainly', async () => {
    const suspended = {
      ...tenantDetail,
      organisation: { ...tenantDetail.organisation, status: 'suspended' },
    };
    renderApp(path, {
      ...signedIn,
      [detailKey]: { body: suspended },
      [`POST /admin/tenants/${ORG_ID}/restore`]: apiError(409, 'conflict', {
        message: 'This organisation is not suspended',
      }),
    });
    await screen.findByRole('heading', { level: 1, name: 'Synthetic Consultancy' });
    expect(screen.getAllByText('Suspended').length).toBeGreaterThan(0);
    press('Restore');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('are held until a person sends or cancels each one');
    expect(dialog).toHaveTextContent('incoming WhatsApp messages reach the inbox');
    fill('Reason', 'Payment received today');
    press('Restore tenant');
    expect(await screen.findByText('This organisation is not suspended')).toBeInTheDocument();
  });
});
