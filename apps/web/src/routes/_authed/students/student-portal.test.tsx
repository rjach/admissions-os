import { chooseSegment } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
  ACTIVE_WITH_CONSENT,
  DATA_REQUEST_ID,
  dataRequest,
  INVITE_RESULT,
  NOT_INVITED,
  NOTICE_VERSION,
  SYNTHETIC_INVITE_URL,
  SYNTHETIC_SIGN_IN_URL,
} from '@/test/synthetic-portal';
import { illustrationIn, LOOKUPS, page, STUDENT, STUDENT_ID } from '@/test/synthetic-records';

const PATH = `/students/${STUDENT_ID}`;
const STATUS = `GET ${PATH}/portal`;
const INVITE = `POST ${PATH}/portal-invite`;
const DISABLE = `POST ${PATH}/portal/disable`;
const CONSENTS = `POST ${PATH}/consents`;
const REQUESTS = `GET ${PATH}/data-requests`;
const DECIDE = `POST /data-requests/${DATA_REQUEST_ID}/decide`;
const FIRST_RENDER_WAIT = { timeout: 3000 };

function routes(overrides: Record<string, unknown> = {}, session = OWNER_SESSION) {
  return {
    'GET /auth/session': ok(session),
    ...LOOKUPS,
    [`GET ${PATH}`]: ok(STUDENT),
    [STATUS]: ok(NOT_INVITED),
    [REQUESTS]: page([]),
    [`GET ${PATH}/timeline`]: page([]),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('student portal tab', () => {
  it('shows the loading state while the portal status loads', async () => {
    fakeApi(routes({ [STATUS]: 'never' }));
    renderApp(`${PATH}/portal`);
    expect(
      await screen.findByRole('status', { name: 'Loading portal access' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('says no consent is recorded, with a picture and the way to record one', async () => {
    fakeApi(routes());
    renderApp(`${PATH}/portal`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'No consent recorded' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getByText('Not invited')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record paper consent' })).toBeInTheDocument();
  });

  it('shows the error state without the server’s words', async () => {
    fakeApi(routes({ [STATUS]: apiError('internal') }));
    renderApp(`${PATH}/portal`);
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('invites the student and shows the link once, with when it stops working', async () => {
    const api = fakeApi(routes({ [INVITE]: ok(INVITE_RESULT) }));
    renderApp(`${PATH}/portal`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Invite to the portal' }, FIRST_RENDER_WAIT),
    );
    expect(await screen.findByText(SYNTHETIC_INVITE_URL)).toBeInTheDocument();
    expect(screen.getByText(/Send it to the student yourself/)).toBeInTheDocument();
    expect(screen.getByText(/The link works once, until .*2099/)).toBeInTheDocument();
    expect(api.callsTo(INVITE)).toHaveLength(1);
  });

  it('shows the sign-in link for an active account, with a copy button and why it is safe to send', async () => {
    fakeApi(routes({ [STATUS]: ok(ACTIVE_WITH_CONSENT) }));
    renderApp(`${PATH}/portal`);
    expect(
      await screen.findByText(SYNTHETIC_SIGN_IN_URL, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy sign-in link' })).toBeInTheDocument();
    expect(screen.getByText(/You can send this to the student at any time/)).toBeInTheDocument();
    expect(
      screen.getByText(/every sign-in needs a code sent to the student’s email/),
    ).toBeInTheDocument();
  });

  it('shows the sign-in link for an invited account too', async () => {
    const invited = {
      ...ACTIVE_WITH_CONSENT,
      account: {
        ...ACTIVE_WITH_CONSENT.account,
        status: 'invited',
        inviteExpiresAt: '2099-01-03T10:00:00.000Z',
      },
    };
    fakeApi(routes({ [STATUS]: ok(invited) }));
    renderApp(`${PATH}/portal`);
    expect(
      await screen.findByText(SYNTHETIC_SIGN_IN_URL, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows no sign-in link for a disabled account', async () => {
    const disabled = {
      ...ACTIVE_WITH_CONSENT,
      account: { ...ACTIVE_WITH_CONSENT.account, status: 'disabled' },
    };
    fakeApi(routes({ [STATUS]: ok(disabled) }));
    renderApp(`${PATH}/portal`);
    expect(await screen.findByText('Disabled', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByText(SYNTHETIC_SIGN_IN_URL)).not.toBeInTheDocument();
  });

  it('copies the sign-in link', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    fakeApi(routes({ [STATUS]: ok(ACTIVE_WITH_CONSENT) }));
    renderApp(`${PATH}/portal`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Copy sign-in link' }, FIRST_RENDER_WAIT),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SYNTHETIC_SIGN_IN_URL));
  });

  it('asks for an email before an invite when the student has none', async () => {
    const api = fakeApi(routes({ [`GET ${PATH}`]: ok({ ...STUDENT, email: null }) }));
    renderApp(`${PATH}/portal`);
    expect(
      await screen.findByText(
        /Add the student’s email before inviting them/,
        {},
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add an email' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Invite to the portal' })).not.toBeInTheDocument();
    expect(api.callsTo(INVITE)).toHaveLength(0);
  });

  it('says plainly when the portal is not switched on', async () => {
    fakeApi(routes({ [INVITE]: apiError('unavailable') }));
    renderApp(`${PATH}/portal`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Invite to the portal' }, FIRST_RENDER_WAIT),
    );
    expect(
      await screen.findByText(/The student portal is not switched on for your organisation/),
    ).toBeInTheDocument();
  });

  it('asks before disabling access, then disables it', async () => {
    const api = fakeApi(
      routes({
        [STATUS]: ok(ACTIVE_WITH_CONSENT),
        [DISABLE]: ok({ studentId: STUDENT_ID, accountId: 'a', status: 'disabled' }),
      }),
    );
    renderApp(`${PATH}/portal`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Disable access' }, FIRST_RENDER_WAIT),
    );
    const confirmation = await screen.findByRole('alertdialog');
    expect(api.callsTo(DISABLE)).toHaveLength(0);
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Disable access' }));
    await waitFor(() => expect(api.callsTo(DISABLE)).toHaveLength(1));
  });

  it('shows the consent record with each tick and who gave it', async () => {
    fakeApi(routes({ [STATUS]: ok(ACTIVE_WITH_CONSENT) }));
    renderApp(`${PATH}/portal`);
    expect(await screen.findByText('Given', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.getByText('A parent or guardian')).toBeInTheDocument();
    expect(screen.getByText('On paper, recorded by staff')).toBeInTheDocument();
    expect(screen.getByText('Not agreed')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('refuses paper consent without both required ticks', async () => {
    const api = fakeApi(routes());
    renderApp(`${PATH}/portal`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Record paper consent' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Record paper consent' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record consent' }));
    expect(
      await within(dialog).findByText(/Both required ticks must be on the paper form/),
    ).toBeInTheDocument();
    expect(api.callsTo(CONSENTS)).toHaveLength(0);
  });

  it('records a guardian’s paper consent as ticked on the form', async () => {
    const api = fakeApi(
      routes({ [CONSENTS]: ok({ studentId: STUDENT_ID, consentId: 'synthetic-consent' }) }),
    );
    renderApp(`${PATH}/portal`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Record paper consent' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Record paper consent' });
    fireEvent.click(
      within(dialog).getByRole('checkbox', { name: /Using their data to provide the service/ }),
    );
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Sending their data abroad/ }));
    chooseSegment('Parent or guardian');
    fireEvent.change(within(dialog).getByLabelText('Guardian’s name'), {
      target: { value: 'Synthetic Guardian' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record consent' }));
    await waitFor(() => expect(api.callsTo(CONSENTS)).toHaveLength(1));
    expect(api.callsTo(CONSENTS)[0]?.body).toEqual({
      noticeVersion: NOTICE_VERSION,
      servicePurposeAccepted: true,
      crossBorderAccepted: true,
      aiReadingAccepted: false,
      givenBy: 'guardian',
      guardianName: 'Synthetic Guardian',
    });
  });

  it('offers the student as signer only at 18 or older, and says when the API finds them under 18', async () => {
    fakeApi(
      routes({
        [CONSENTS]: apiError('invalid_input', [{ path: 'body.givenBy', message: 'Synthetic' }]),
      }),
    );
    renderApp(`${PATH}/portal`);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Record paper consent' }, FIRST_RENDER_WAIT),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Record paper consent' });
    expect(within(dialog).getByText('The student (18 or older)')).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole('checkbox', { name: /Using their data to provide the service/ }),
    );
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Sending their data abroad/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record consent' }));
    expect(
      await within(dialog).findByText(/under 18 by the date of birth on their record/),
    ).toBeInTheDocument();
  });

  it('hides portal and consent actions from a documentation officer', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'documentation_officer' })));
    renderApp(`${PATH}/portal`);
    await screen.findByRole('heading', { name: 'No consent recorded' }, FIRST_RENDER_WAIT);
    expect(screen.queryByRole('button', { name: 'Invite to the portal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record paper consent' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Data requests' })).not.toBeInTheDocument();
    expect(api.callsTo(REQUESTS)).toHaveLength(0);
  });

  it('lets the owner decide a data request, saying nothing is deleted', async () => {
    const api = fakeApi(
      routes({
        [REQUESTS]: page([dataRequest({ kind: 'deletion' })]),
        [DECIDE]: ok({ studentId: STUDENT_ID, dataRequestId: DATA_REQUEST_ID }),
      }),
    );
    renderApp(`${PATH}/portal`);
    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: /^Decide the deletion request/ },
        FIRST_RENDER_WAIT,
      ),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Decide: Deletion request' });
    expect(within(dialog).getByText(/Nothing is corrected or deleted automatically/)).toBeVisible();
    chooseSegment('Declined');
    fireEvent.change(within(dialog).getByLabelText('Note to the student'), {
      target: { value: 'Synthetic note: we must keep this record for now.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(api.callsTo(DECIDE)).toHaveLength(1));
    expect(api.callsTo(DECIDE)[0]?.body).toEqual({
      status: 'declined',
      note: 'Synthetic note: we must keep this record for now.',
    });
  });

  it('says when the student has no data requests, with a picture', async () => {
    fakeApi(routes());
    renderApp(`${PATH}/portal`);
    const heading = await screen.findByRole(
      'heading',
      { name: 'No data requests' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });
});
