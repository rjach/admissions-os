import { chooseOption, chooseSegment } from '@aos/ui/test';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  sessionAs,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { first, illustrationIn, LEAD_ROW, LOOKUPS, page } from '@/test/synthetic-records';

const SESSION = { 'GET /auth/session': ok(OWNER_SESSION), ...LOOKUPS };

describe('leads screen', () => {
  it('shows the loading state while leads load', async () => {
    fakeApi({ ...SESSION, 'GET /leads': 'never' });
    renderApp('/leads');
    expect(
      await screen.findByLabelText('Loading leads', undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
  });

  it('lists leads with source, branch, owner and stage', async () => {
    fakeApi({ ...SESSION, 'GET /leads': page([LEAD_ROW]) });
    renderApp('/leads');
    const link = await screen.findByRole('link', { name: 'Synthetic Enquirer' });
    const row = link.closest('li');
    expect(row).toHaveTextContent('Walk-in · Synthetic Town Office · Synthetic Counsellor');
    expect(row).toHaveTextContent('New');
  });

  it('shows the empty state with its picture and the way to add one', async () => {
    fakeApi({ ...SESSION, 'GET /leads': page([]) });
    renderApp('/leads');
    const heading = await screen.findByRole('heading', { name: 'No enquiries yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getAllByRole('link', { name: 'New enquiry' }).length).toBeGreaterThan(0);
  });

  it('filters by stage through the address, and offers to clear when nothing matches', async () => {
    const api = fakeApi({
      ...SESSION,
      'GET /leads': page([LEAD_ROW]),
      'GET /leads?stage=lost': page([]),
    });
    const { router } = renderApp('/leads');
    await screen.findByRole('link', { name: 'Synthetic Enquirer' });
    await chooseOption(screen.getByRole('combobox', { name: 'Stage' }), 'Lost');
    expect(
      await screen.findByRole('heading', { name: 'No leads match these filters' }),
    ).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ stage: 'lost' });
    expect(api.callsTo('GET /leads?stage=lost')).toHaveLength(1);

    fireEvent.click(first(screen.getAllByRole('button', { name: 'Clear filters' })));
    expect(await screen.findByRole('link', { name: 'Synthetic Enquirer' })).toBeInTheDocument();
  });

  it('shows the board with a column per stage', async () => {
    fakeApi({
      ...SESSION,
      'GET /leads': page([LEAD_ROW]),
      'GET /leads/board': ok({
        columns: [
          { stage: 'new', count: 1, items: [LEAD_ROW] },
          { stage: 'contacted', count: 0, items: [] },
        ],
      }),
    });
    renderApp('/leads');
    await screen.findByRole('link', { name: 'Synthetic Enquirer' });
    chooseSegment('Board');
    expect(await screen.findByRole('list', { name: 'Leads by stage' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'New' })).toHaveTextContent('Synthetic Enquirer');
  });

  it('shows the error state with a retry, never the raw message', async () => {
    fakeApi({ ...SESSION, 'GET /leads': apiError('internal') });
    renderApp('/leads');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the no-access state to a documentation officer without asking the API', async () => {
    const api = fakeApi({ 'GET /auth/session': ok(sessionAs({ role: 'documentation_officer' })) });
    renderApp('/leads');
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /leads')).toHaveLength(0);
  });
});
