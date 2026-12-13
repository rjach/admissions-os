import { chooseOption } from '@aos/ui/test';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { illustrationIn, LOOKUPS, page, STUDENT_ROW } from '@/test/synthetic-records';

const SESSION = { 'GET /auth/session': ok(OWNER_SESSION), ...LOOKUPS };
const SEARCH_TEXT = 'Synthetic';

describe('students screen', () => {
  it('shows the loading state while students load', async () => {
    fakeApi({ ...SESSION, 'GET /students': 'never' });
    renderApp('/students');
    expect(
      await screen.findByLabelText('Loading students', undefined, { timeout: 3000 }),
    ).toBeInTheDocument();
  });

  it('lists students with counsellor, branch, intake and stage', async () => {
    fakeApi({ ...SESSION, 'GET /students': page([STUDENT_ROW]) });
    renderApp('/students');
    const row = (await screen.findByRole('link', { name: 'Synthetic Student' })).closest('li');
    expect(row).toHaveTextContent('Synthetic Counsellor · Synthetic Town Office · July 2027');
    expect(row).toHaveTextContent('Documents');
  });

  it('shows the empty state with its picture when there are no students', async () => {
    fakeApi({ ...SESSION, 'GET /students': page([]) });
    renderApp('/students');
    const heading = await screen.findByRole('heading', { name: 'No students yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('filters by stage in the address and says when nothing matches', async () => {
    fakeApi({
      ...SESSION,
      'GET /students': page([STUDENT_ROW]),
      'GET /students?stage=visa': page([]),
    });
    const { router } = renderApp('/students');
    await screen.findByRole('link', { name: 'Synthetic Student' });
    await chooseOption(screen.getByRole('combobox', { name: 'Stage' }), 'Visa');
    expect(
      await screen.findByRole('heading', { name: 'No students match these filters' }),
    ).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ stage: 'visa' });
  });

  it('searches with the text in the request body, never in the address', async () => {
    const api = fakeApi({
      ...SESSION,
      'GET /students': page([]),
      'POST /students/search': page([STUDENT_ROW]),
    });
    const { router } = renderApp('/students');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search students' }), {
      target: { value: SEARCH_TEXT },
    });
    expect(await screen.findByRole('link', { name: 'Synthetic Student' })).toBeInTheDocument();
    expect(api.callsTo('POST /students/search')[0]?.body).toEqual({ text: SEARCH_TEXT, limit: 25 });
    expect(router.state.location.href).not.toContain(SEARCH_TEXT);
    expect(api.calls.every((call) => !call.path.includes(SEARCH_TEXT))).toBe(true);
  });

  it('says when a search finds nobody', async () => {
    fakeApi({
      ...SESSION,
      'GET /students': page([STUDENT_ROW]),
      'POST /students/search': page([]),
    });
    renderApp('/students');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search students' }), {
      target: { value: 'Nobody' },
    });
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'No students match this search' }),
      ).toBeInTheDocument(),
    );
  });

  it('shows the error state with a retry', async () => {
    fakeApi({ ...SESSION, 'GET /students': apiError('internal') });
    renderApp('/students');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the no-access state to front desk without asking the API', async () => {
    const api = fakeApi({ 'GET /auth/session': ok(sessionAs({ role: 'front_desk' })) });
    renderApp('/students');
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /students')).toHaveLength(0);
  });
});
