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
import { DATA_REQUEST_ID, dataRequest } from '@/test/synthetic-portal';
import { illustrationIn, page, STUDENT_ID } from '@/test/synthetic-records';

const LIST = 'GET /data-requests';
const DECIDE = `POST /data-requests/${DATA_REQUEST_ID}/decide`;
const FIRST_RENDER_WAIT = { timeout: 3000 };

function routes(overrides: Record<string, unknown> = {}, session = OWNER_SESSION) {
  return {
    'GET /auth/session': ok(session),
    [LIST]: page([dataRequest()]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('data requests in the compliance hub', () => {
  it('lists requests with the student’s words and a link to the student', async () => {
    fakeApi(routes());
    renderApp('/compliance/data-requests');
    expect(
      await screen.findByText(
        'Synthetic request: my school name is spelled wrongly.',
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the student' })).toHaveAttribute(
      'href',
      `/students/${STUDENT_ID}/portal`,
    );
    expect(screen.getByText(/Nothing is corrected or deleted automatically/)).toBeInTheDocument();
  });

  it('says there are none yet, with a picture', async () => {
    fakeApi(routes({ [LIST]: page([]) }));
    renderApp('/compliance/data-requests');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No data requests' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows the error state without the server’s words', async () => {
    fakeApi(routes({ [LIST]: apiError('internal') }));
    renderApp('/compliance/data-requests');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('filters by status and offers to clear a filter that matches nothing', async () => {
    const api = fakeApi(routes({ 'GET /data-requests?status=declined': page([]) }));
    renderApp('/compliance/data-requests');
    await chooseOption(
      await screen.findByRole('combobox', { name: 'Status' }, FIRST_RENDER_WAIT),
      'Declined',
    );
    expect(
      await screen.findByRole('heading', { name: 'Nothing matches this filter' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /data-requests?status=declined')).toHaveLength(1);
  });

  it('records a decision with a note for the student', async () => {
    const api = fakeApi(
      routes({ [DECIDE]: ok({ studentId: STUDENT_ID, dataRequestId: DATA_REQUEST_ID }) }),
    );
    renderApp('/compliance/data-requests');
    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: /^Decide the correction request/ },
        FIRST_RENDER_WAIT,
      ),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Decide: Correction request' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    expect(within(dialog).getByLabelText('Note to the student')).toHaveAccessibleDescription(
      'Write a note for the student.',
    );
    fireEvent.change(within(dialog).getByLabelText('Note to the student'), {
      target: { value: 'Synthetic note: corrected on your record.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(api.callsTo(DECIDE)).toHaveLength(1));
    expect(api.callsTo(DECIDE)[0]?.body).toEqual({
      status: 'done',
      note: 'Synthetic note: corrected on your record.',
    });
  });

  it('warns on a deletion request that the product cannot delete records yet', async () => {
    fakeApi(routes({ [LIST]: page([dataRequest({ kind: 'deletion' })]) }));
    renderApp('/compliance/data-requests');
    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: /^Decide the deletion request/ },
        FIRST_RENDER_WAIT,
      ),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Decide: Deletion request' });
    expect(within(dialog).getByRole('note')).toHaveTextContent(
      'The product cannot delete student records yet. Do not choose Done unless the information is gone',
    );
  });

  it('says why the API refused the wording of a note', async () => {
    fakeApi(
      routes({
        [DECIDE]: apiError('invalid_input', [{ path: 'body.note', message: 'Synthetic' }]),
      }),
    );
    renderApp('/compliance/data-requests');
    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: /^Decide the correction request/ },
        FIRST_RENDER_WAIT,
      ),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Decide: Correction request' });
    fireEvent.change(within(dialog).getByLabelText('Note to the student'), {
      target: { value: 'Synthetic note.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    expect(
      await within(dialog).findByText(/wording we never send to a student/),
    ).toBeInTheDocument();
  });

  it('shows a decided request with its decision and no way to decide again', async () => {
    fakeApi(
      routes({
        [LIST]: page([
          dataRequest({
            status: 'done',
            decisionNote: 'Synthetic note: corrected.',
            decidedAt: '2026-12-07T10:00:00.000Z',
            decidedBy: { id: 'm1', name: 'Synthetic Owner' },
          }),
        ]),
      }),
    );
    renderApp('/compliance/data-requests');
    expect(
      await screen.findByText('Synthetic note: corrected.', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText(/Decided by Synthetic Owner/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Decide/ })).not.toBeInTheDocument();
  });

  it('shows the no-access state to a branch manager without asking the API', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'branch_manager' })));
    renderApp('/compliance/data-requests');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo(LIST)).toHaveLength(0);
  });
});
