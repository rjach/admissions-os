import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  illustrationIn,
  LOOKUPS,
  page,
  STUDENT,
  STUDENT_ID,
  VISA_CASE_ID,
  VISA_CASE_ROW,
  VISA_STAGES_PATH,
  visaStagesOf,
} from '@/test/synthetic-records';

const STUDENT_PATH = `/students/${STUDENT_ID}`;
const CASES = `/visa-cases?studentId=${STUDENT_ID}`;
const FIRST_RENDER_WAIT = { timeout: 3000 };

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STUDENT_PATH}`]: ok(STUDENT),
    [`GET ${VISA_STAGES_PATH}`]: ok(visaStagesOf()),
    [`GET ${CASES}`]: page([VISA_CASE_ROW]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

function stateOf(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

describe('student visa tab', () => {
  it('lists the student’s visa cases with the stage from the pack and a link to each', async () => {
    fakeApi(routes());
    renderApp(`${STUDENT_PATH}/visa`);
    const list = await screen.findByRole('list', { name: 'Visa cases' }, FIRST_RENDER_WAIT);
    expect(
      within(list).getByRole('link', { name: 'Synthetic Institute of Study' }),
    ).toHaveAttribute('href', `/visa/${VISA_CASE_ID}`);
    expect(within(list).getByText('Synthetic evidence gathering')).toBeInTheDocument();
  });

  it('explains where a case comes from when there is none, with a picture', async () => {
    fakeApi(routes({ [`GET ${CASES}`]: page([]) }));
    renderApp(`${STUDENT_PATH}/visa`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'No visa case yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(within(stateOf(heading)).getByText(/once its CoE is issued/)).toBeInTheDocument();
    expect(
      within(stateOf(heading)).getByRole('link', { name: 'Open the applications' }),
    ).toHaveAttribute('href', `${STUDENT_PATH}/applications`);
  });

  it('shows an error with a retry, never the server’s words', async () => {
    fakeApi(routes({ [`GET ${CASES}`]: apiError('internal') }));
    renderApp(`${STUDENT_PATH}/visa`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'Something went wrong' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows the loading state while the cases load', async () => {
    fakeApi(routes({ [`GET ${CASES}`]: 'never' }));
    renderApp(`${STUDENT_PATH}/visa`);
    expect(
      await screen.findByRole('status', { name: 'Loading visa cases' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });
});
