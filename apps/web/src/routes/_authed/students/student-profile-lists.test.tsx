import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, RAW_SERVER_MESSAGE } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import { EMPTY_PROFILE, FILLED_PROFILE, REVEALED_VISA_HISTORY } from '@/test/synthetic-portal';
import { illustrationIn, LOOKUPS, page, STUDENT, STUDENT_ID } from '@/test/synthetic-records';

const PATH = `/students/${STUDENT_ID}`;
const PROFILE = `GET ${PATH}/profile`;
const REVEAL = `POST ${PATH}/profile/reveal-visa-history`;
const FIRST_RENDER_WAIT = { timeout: 3000 };

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${PATH}`]: ok(STUDENT),
    [PROFILE]: ok(FILLED_PROFILE),
    [`GET ${PATH}/timeline`]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('profile from the student', () => {
  it('shows the loading state while the student’s lists load', async () => {
    fakeApi(routes({ [PROFILE]: 'never' }));
    renderApp(`${PATH}/profile`);
    expect(
      await screen.findByRole(
        'status',
        { name: 'Loading what the student wrote' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
  });

  it('says the student has not filled it in yet, with a picture', async () => {
    fakeApi(routes({ [PROFILE]: ok(EMPTY_PROFILE) }));
    renderApp(`${PATH}/profile`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'Nothing from the student yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('shows the error state without the server’s words', async () => {
    fakeApi(routes({ [PROFILE]: apiError('internal') }));
    renderApp(`${PATH}/profile`);
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows the lists as the student wrote them, with the visa history masked', async () => {
    const api = fakeApi(routes());
    renderApp(`${PATH}/profile`);
    expect(
      await screen.findByText(
        'Synthetic Sponsor, Father, +977 000 000 0009',
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText('None given').length).toBeGreaterThan(0);
    expect(screen.getByText('1 entry, masked')).toBeInTheDocument();
    expect(screen.queryByText(/Synthetic refusal note/)).not.toBeInTheDocument();
    expect(api.callsTo(REVEAL)).toHaveLength(0);
  });

  it('shows the visa history on request, through the audited reveal, and hides it again', async () => {
    const api = fakeApi(routes({ [REVEAL]: ok(REVEALED_VISA_HISTORY) }));
    renderApp(`${PATH}/profile`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show the visa history' }, FIRST_RENDER_WAIT),
    );
    expect(await screen.findByText('Synthetic refusal note.')).toBeInTheDocument();
    expect(api.callsTo(REVEAL)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Hide the visa history' }));
    await waitFor(() =>
      expect(screen.queryByText('Synthetic refusal note.')).not.toBeInTheDocument(),
    );
  });
});
