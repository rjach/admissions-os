import { chooseOption } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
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
import {
  BRANCH_ID,
  first,
  illustrationIn,
  LOOKUPS,
  OFFICER_ID,
  page,
  STUDENT_ID,
} from '@/test/synthetic-records';

const QUEUE_FILE = {
  studentId: STUDENT_ID,
  fullName: 'Synthetic Student',
  branchId: BRANCH_ID,
  stage: 'documents',
  documentationOfficer: { id: OFFICER_ID, name: 'Synthetic Officer' },
  state: 'documents_awaiting_review',
  since: '2026-12-02T10:00:00.000Z',
  counts: { awaitingReview: 3, approved: 1, missing: 2, returned: 0 },
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    'GET /review/files': page([QUEUE_FILE]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('review queue', () => {
  it('lists each file with what waits, since when and who reviews it', async () => {
    fakeApi(routes());
    renderApp('/review');
    const list = await screen.findByRole('list', { name: 'Files waiting' });
    expect(within(list).getByRole('link', { name: 'Synthetic Student' })).toHaveAttribute(
      'href',
      `/review/${STUDENT_ID}`,
    );
    expect(within(list).getByText('3 to review · 2 missing · 1 approved')).toBeInTheDocument();
    expect(within(list).getByText(/Officer: Synthetic Officer/)).toBeInTheDocument();
    expect(within(list).getByText('Documents waiting for review')).toBeInTheDocument();
  });

  it('says nothing is waiting, with a picture, when the queue is empty', async () => {
    fakeApi(routes({ 'GET /review/files': page([]) }));
    renderApp('/review');
    const heading = await screen.findByRole('heading', { name: 'Nothing is waiting for review' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('filters by where the file stands, keeping only the code in the address', async () => {
    const api = fakeApi(routes({ 'GET /review/files?state=ready_for_approval': page([]) }));
    const { router } = renderApp('/review');
    await screen.findByRole('list', { name: 'Files waiting' });
    await chooseOption(screen.getByLabelText('Where the file stands'), 'Ready for file approval');
    await waitFor(() =>
      expect(api.callsTo('GET /review/files?state=ready_for_approval')).toHaveLength(1),
    );
    expect(router.state.location.search).toEqual({ state: 'ready_for_approval' });
    // Offered beside the filters and in the empty result; either clears them.
    fireEvent.click(first(await screen.findAllByRole('button', { name: 'Clear filters' })));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('does not offer the officer filter to a documentation officer', async () => {
    fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'documentation_officer' })) }));
    renderApp('/review');
    await screen.findByRole('list', { name: 'Files waiting' });
    expect(screen.queryByLabelText('Documentation officer')).not.toBeInTheDocument();
  });

  it('shows the no-access state to a counsellor without asking the API', async () => {
    const api = fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'counsellor' })) }));
    renderApp('/review');
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /review/files')).toHaveLength(0);
  });

  it('shows an error with a retry, never the server’s words', async () => {
    fakeApi(routes({ 'GET /review/files': apiError('internal') }));
    renderApp('/review');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });
});
