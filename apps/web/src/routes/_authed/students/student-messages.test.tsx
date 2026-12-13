import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { message, STAFF_REPLY } from '@/test/synthetic-portal';
import { illustrationIn, LOOKUPS, page, STUDENT, STUDENT_ID } from '@/test/synthetic-records';

const PATH = `/students/${STUDENT_ID}`;
const THREAD = `GET ${PATH}/messages`;
const REPLY = `POST ${PATH}/messages`;
const FIRST_RENDER_WAIT = { timeout: 3000 };

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${PATH}`]: ok(STUDENT),
    [THREAD]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('student messages tab', () => {
  it('shows the loading state while the thread loads', async () => {
    fakeApi(routes({ [THREAD]: 'never' }));
    renderApp(`${PATH}/messages`);
    expect(
      await screen.findByRole('status', { name: 'Loading messages' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('says there are no messages yet, with a picture', async () => {
    fakeApi(routes());
    renderApp(`${PATH}/messages`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'No messages yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows the error state without the server’s words', async () => {
    fakeApi(routes({ [THREAD]: apiError('internal') }));
    renderApp(`${PATH}/messages`);
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows who wrote each message and whether the student has read a reply', async () => {
    fakeApi(routes({ [THREAD]: page([STAFF_REPLY, message()]) }));
    renderApp(`${PATH}/messages`);
    expect(
      await screen.findByText('Synthetic reply: the bank statement.', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    // The thread fades in: wait for the end of the animation, not only for the text (flaky under load).
    await waitFor(() =>
      expect(
        screen.getByText('Synthetic question: which documents are still missing?'),
      ).toBeVisible(),
    );
    expect(screen.getByText('From the student')).toBeInTheDocument();
    expect(screen.getByText('Synthetic Counsellor')).toBeInTheDocument();
    expect(screen.getByText('Not read yet')).toBeInTheDocument();
  });

  it('sends a reply and refreshes the thread', async () => {
    const api = fakeApi(
      routes({ [REPLY]: ok({ studentId: STUDENT_ID, messageId: 'synthetic-message' }) }),
    );
    renderApp(`${PATH}/messages`);
    fireEvent.change(
      await screen.findByLabelText('Message to the student', {}, FIRST_RENDER_WAIT),
      { target: { value: 'Synthetic reply: please bring the transcript.' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.callsTo(REPLY)).toHaveLength(1));
    expect(api.callsTo(REPLY)[0]?.body).toEqual({
      body: 'Synthetic reply: please bring the transcript.',
    });
    await waitFor(() => expect(api.callsTo(THREAD)).toHaveLength(2));
  });

  it('asks for a message before sending', async () => {
    const api = fakeApi(routes());
    renderApp(`${PATH}/messages`);
    fireEvent.click(await screen.findByRole('button', { name: 'Send' }, FIRST_RENDER_WAIT));
    expect(screen.getByLabelText('Message to the student')).toHaveAccessibleDescription(
      'Write the message first.',
    );
    expect(api.callsTo(REPLY)).toHaveLength(0);
  });
});
