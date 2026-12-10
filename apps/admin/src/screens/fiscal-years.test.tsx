import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  fill,
  financeSession,
  NEVER,
  press,
  renderApp,
  supportSession,
} from '@/test/render-app';
import { fiscalYears } from '@/test/synthetic/fixtures';

const path = '/billing/fiscal-years';
const api = {
  'GET /admin/auth/session': { body: financeSession },
  'GET /admin/fiscal-years': { body: fiscalYears },
};

describe('fiscal years screen', () => {
  it('shows a skeleton while the years load', async () => {
    renderApp(path, { ...api, 'GET /admin/fiscal-years': NEVER });
    expect(await screen.findByLabelText('Loading fiscal years')).toBeInTheDocument();
  });

  it('shows the error state', async () => {
    renderApp(path, { ...api, 'GET /admin/fiscal-years': apiError(500, 'internal') });
    expect(await screen.findByText(/req-synthetic-1/)).toBeInTheDocument();
  });

  it('refuses the screen to support', async () => {
    renderApp(path, { ...api, 'GET /admin/auth/session': { body: supportSession } });
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('explains why the year is started by hand and shows the next numbers', async () => {
    renderApp(path, api);
    expect(await screen.findByText('AOS-2083/84-000002', { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/AOS-CN-2083\/84-000001/)).toBeInTheDocument();
    expect(screen.getByText(/no sourced Nepali calendar/)).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();
  });

  it('says issuing is refused when no year is started', async () => {
    renderApp(path, { ...api, 'GET /admin/fiscal-years': { body: { items: [] } } });
    expect(
      await screen.findByRole('heading', { name: 'No fiscal year started' }),
    ).toBeInTheDocument();
  });

  it('checks the label is written as a fiscal year before sending', async () => {
    const { changes } = renderApp(path, api);
    await screen.findByText(/AOS-CN-2083/);
    press('Start fiscal year');
    fill('Fiscal year', '2084/86');
    fill('Reason', 'New year began');
    const dialog = await screen.findByRole('dialog');
    press(/^Start fiscal year$/);
    expect(await within(dialog).findByText(/Write it as 2083\/84/)).toBeInTheDocument();
    expect(changes()).toEqual([]);
  });

  it('starts a fiscal year with a reason and shows a conflict plainly', async () => {
    const { changes } = renderApp(path, {
      ...api,
      'POST /admin/fiscal-years': apiError(409, 'conflict', {
        message: 'This fiscal year has already been started',
      }),
    });
    await screen.findByText(/AOS-CN-2083/);
    press('Start fiscal year');
    const dialog = await screen.findByRole('dialog');
    fill('Fiscal year', '2083/84');
    fill('Reason', 'New year began');
    press(/^Start fiscal year$/);
    expect(
      await within(dialog).findByText('This fiscal year has already been started'),
    ).toBeInTheDocument();
    expect(changes()[0]?.body).toEqual({ label: '2083/84', reason: 'New year began' });
  });

  it('fills in the year after the latest one', async () => {
    renderApp(path, api);
    await screen.findByText(/AOS-CN-2083/);
    press('Start fiscal year');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Fiscal year')).toHaveValue('2084/85');
  });

  it('shows the API’s sentence under the year when it refuses one, by the code and field', async () => {
    renderApp(path, {
      ...api,
      'POST /admin/fiscal-years': apiError(409, 'conflict', {
        message:
          'Only 2084/85 can be started: it is the year after 2083/84, the latest one started.',
        // Any issue on the field counts: the screen reads the code and the message, not this text.
        issues: [{ path: 'fiscal_year', message: 'synthetic_reason' }],
      }),
    });
    await screen.findByText(/AOS-CN-2083/);
    press('Start fiscal year');
    const dialog = await screen.findByRole('dialog');
    fill('Fiscal year', '2085/86');
    fill('Reason', 'New year began');
    press(/^Start fiscal year$/);
    const sentence =
      'Only 2084/85 can be started: it is the year after 2083/84, the latest one started.';
    expect(await within(dialog).findByText(sentence)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Fiscal year')).toHaveAccessibleDescription(
      new RegExp(sentence.replace(/[/.]/g, '\\$&')),
    );
    expect(within(dialog).getAllByText(/Only 2084\/85 can be started/)).toHaveLength(1);
  });
});
