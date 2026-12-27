import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  apiError,
  EMPTY_TODAY,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
} from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { illustrationIn, LEAD_ROW, STUDENT_ROW, TASK, TASK_ID } from '@/test/synthetic-records';

const BUSY_DAY = {
  ...EMPTY_TODAY,
  tasks: { total: 1, items: [TASK] },
  followUps: { total: 1, items: [LEAD_ROW] },
  filesWaitingOnMe: { total: 1, items: [STUDENT_ROW] },
};

describe('today screen', () => {
  it('shows the loading state while the day loads', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /today': 'never' });
    renderApp('/today');
    expect(
      await screen.findByLabelText('Loading your day', undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
  });

  it('says nothing is due, with its picture, when the day is empty', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /today': ok(EMPTY_TODAY) });
    renderApp('/today');
    const heading = await screen.findByRole('heading', { name: 'Nothing due this week' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('lists tasks, follow-ups and files, each linking to its record', async () => {
    fakeApi({ 'GET /auth/session': ok(OWNER_SESSION), 'GET /today': ok(BUSY_DAY) });
    renderApp('/today');
    expect(await screen.findByText(TASK.title)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Synthetic Enquirer' })).toHaveAttribute(
      'href',
      `/leads/${LEAD_ROW.id}`,
    );
    expect(screen.getByRole('link', { name: 'Synthetic Student' })).toHaveAttribute(
      'href',
      `/students/${STUDENT_ROW.id}`,
    );
  });

  it('marks a task done from the day', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /today': ok(BUSY_DAY),
      [`POST /tasks/${TASK_ID}/complete`]: ok({ taskId: TASK_ID }),
    });
    renderApp('/today');
    fireEvent.click(await screen.findByRole('checkbox', { name: `Mark done: ${TASK.title}` }));
    await waitFor(() => expect(api.callsTo(`POST /tasks/${TASK_ID}/complete`)).toHaveLength(1));
    expect(api.callsTo(`POST /tasks/${TASK_ID}/complete`)[0]?.body).toEqual({});
  });

  it('shows the error state with a retry, never the raw message', async () => {
    const api = fakeApi({
      'GET /auth/session': ok(OWNER_SESSION),
      'GET /today': apiError('internal'),
    });
    renderApp('/today');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
    api.answer('GET /today', ok(EMPTY_TODAY));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { name: 'Nothing due this week' }),
    ).toBeInTheDocument();
  });
});
