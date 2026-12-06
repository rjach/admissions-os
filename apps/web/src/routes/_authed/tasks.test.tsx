import { chooseDatePreset, chooseSegment } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { first, illustrationIn, LOOKUPS, page, TASK, TASK_ID } from '@/test/synthetic-records';

const SESSION = { 'GET /auth/session': ok(OWNER_SESSION), ...LOOKUPS };

describe('tasks screen', () => {
  it('lists open tasks with a link to the record they are about', async () => {
    fakeApi({ ...SESSION, 'GET /tasks?state=open': page([TASK]) });
    renderApp('/tasks');
    expect(await screen.findByText(TASK.title)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the student' })).toBeInTheDocument();
  });

  it('shows the all-done state with its picture when nothing is open', async () => {
    fakeApi({ ...SESSION, 'GET /tasks?state=open': page([]) });
    renderApp('/tasks');
    const heading = await screen.findByRole('heading', { name: 'No open tasks' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows finished tasks when asked', async () => {
    fakeApi({
      ...SESSION,
      'GET /tasks?state=open': page([]),
      'GET /tasks?state=done': page([
        { ...TASK, state: 'done', completedAt: '2026-12-02T10:00:00.000Z' },
      ]),
    });
    renderApp('/tasks');
    await screen.findByRole('heading', { name: 'No open tasks' });
    chooseSegment('Done');
    expect(await screen.findByText('Done 2 Dec 2026')).toBeInTheDocument();
  });

  it('adds a task for oneself with a due date from a preset', async () => {
    const api = fakeApi({
      ...SESSION,
      'GET /tasks?state=open': page([]),
      'POST /tasks': ok({ taskId: TASK_ID }),
    });
    renderApp('/tasks');
    fireEvent.click(first(await screen.findAllByRole('button', { name: 'New task' })));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('What needs doing'), {
      target: { value: 'Synthetic task' },
    });
    await chooseDatePreset(within(dialog).getByLabelText('Due'), 'Tomorrow');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    await waitFor(() => expect(api.callsTo('POST /tasks')).toHaveLength(1));
    const body = api.callsTo('POST /tasks')[0]?.body as Record<string, unknown>;
    expect(body.title).toBe('Synthetic task');
    expect(typeof body.dueAt).toBe('string');
    expect(body).not.toHaveProperty('assigneeMemberId');
  });

  it('asks for a title and a date before sending', async () => {
    const api = fakeApi({ ...SESSION, 'GET /tasks?state=open': page([]) });
    renderApp('/tasks');
    fireEvent.click(first(await screen.findAllByRole('button', { name: 'New task' })));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    expect(within(dialog).getByLabelText('What needs doing')).toHaveAccessibleDescription(
      'Say what needs doing.',
    );
    expect(api.callsTo('POST /tasks')).toHaveLength(0);
  });

  it('shows the error state when tasks fail to load', async () => {
    fakeApi({ ...SESSION, 'GET /tasks?state=open': apiError('internal') });
    renderApp('/tasks');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
  });

  it('offers a counsellor no choice of whose tasks to see', async () => {
    fakeApi({
      ...SESSION,
      'GET /auth/session': ok(sessionAs({ role: 'counsellor' })),
      'GET /tasks?state=open': page([]),
    });
    renderApp('/tasks');
    await screen.findByRole('heading', { name: 'No open tasks' });
    expect(screen.queryByRole('combobox', { name: 'Assigned to' })).not.toBeInTheDocument();
  });
});
