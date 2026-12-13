import { chooseOption, pickFromCombobox } from '@aos/ui/test';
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
import { AUDIT_EVENT, COMPLIANCE_LOOKUPS, CSV_FILE } from '@/test/synthetic-compliance';
import { COUNSELLOR_ID, first, illustrationIn, page, STUDENT_ID } from '@/test/synthetic-records';

const FIRST_RENDER_WAIT = { timeout: 3000 };

type Routes = Parameters<typeof fakeApi>[0];

function routes(overrides: Routes = {}, session = OWNER_SESSION): Routes {
  return {
    'GET /auth/session': ok(session),
    ...COMPLIANCE_LOOKUPS,
    'GET /audit-events': page([
      AUDIT_EVENT,
      {
        ...AUDIT_EVENT,
        id: '00000000000000000000a721',
        action: 'document.upload_complete',
        resourceType: 'document',
        actorKind: 'system',
        actorUserId: null,
        actor: null,
        onBehalfOf: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
      },
    ]),
    ...overrides,
  };
}

function stateOf(heading: HTMLElement): HTMLElement {
  const state = heading.closest<HTMLElement>('[role="status"]');
  if (!state) throw new Error('The heading is not inside an empty state');
  return state;
}

describe('/compliance/audit', () => {
  it('names people and actions in words, and records by ID', async () => {
    fakeApi(routes());
    renderApp('/compliance/audit');
    const list = await screen.findByRole('list', { name: 'Audit events' }, FIRST_RENDER_WAIT);
    expect(within(list).getByText('Added a student')).toBeInTheDocument();
    expect(within(list).getAllByText(STUDENT_ID)).toHaveLength(2);
    expect(within(list).getByText('Synthetic Owner')).toBeInTheDocument();
    expect(
      within(list).getByText('Admissions OS (automatic), for Synthetic Counsellor'),
    ).toBeInTheDocument();
  });

  it('filters by record type and person as they are chosen, through the address', async () => {
    const api = fakeApi(
      routes({
        'GET /audit-events?resourceType=student': page([AUDIT_EVENT]),
        [`GET /audit-events?memberId=${COUNSELLOR_ID}&resourceType=student`]: page([]),
      }),
    );
    const { router } = renderApp('/compliance/audit');
    await chooseOption(
      await screen.findByLabelText('Record type', {}, FIRST_RENDER_WAIT),
      'Student',
    );
    await waitFor(() =>
      expect(api.callsTo('GET /audit-events?resourceType=student')).toHaveLength(1),
    );
    await pickFromCombobox(screen.getByLabelText('Person'), /Synthetic Counsellor/);
    const heading = await screen.findByRole('heading', { name: 'Nothing matches these filters' });
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
    expect(router.state.location.search).toEqual({
      resourceType: 'student',
      memberId: COUNSELLOR_ID,
    });
  });

  it('names a page support opened by its route and the record IDs in its path', async () => {
    fakeApi(
      routes({
        'GET /audit-events': page([
          {
            ...AUDIT_EVENT,
            action: 'support.read',
            resourceType: 'route',
            resourceId: `GET /students/:studentId/notes/:noteId studentId=${STUDENT_ID} noteId=not_an_id`,
            actorKind: 'platform_support',
            actorUserId: null,
            actor: null,
          },
        ]),
      }),
    );
    renderApp('/compliance/audit');
    const list = await screen.findByRole('list', { name: 'Audit events' }, FIRST_RENDER_WAIT);
    expect(within(list).getByText('Admissions OS support opened this')).toBeInTheDocument();
    expect(within(list).getByText('GET /students/:studentId/notes/:noteId')).toBeInTheDocument();
    expect(within(list).getByText(`Records: ${STUDENT_ID}, not an ID`)).toBeInTheDocument();
    expect(within(list).getByText('Admissions OS support')).toBeInTheDocument();
  });

  it('offers the support refusals as an action filter', async () => {
    const refused = 'GET /audit-events?action=support.refused';
    const api = fakeApi(routes({ [refused]: page([]) }));
    renderApp('/compliance/audit');
    await pickFromCombobox(
      await screen.findByLabelText('Action', {}, FIRST_RENDER_WAIT),
      /Admissions OS support was refused this/,
    );
    await waitFor(() => expect(api.callsTo(refused)).toHaveLength(1));
  });

  it('filters by an action picked from the common ones', async () => {
    const api = fakeApi(routes({ 'GET /audit-events?action=licence.record': page([]) }));
    renderApp('/compliance/audit');
    await pickFromCombobox(
      await screen.findByLabelText('Action', {}, FIRST_RENDER_WAIT),
      /Recorded a licence/,
    );
    await waitFor(() =>
      expect(api.callsTo('GET /audit-events?action=licence.record')).toHaveLength(1),
    );
  });

  it('clears every filter at once', async () => {
    fakeApi(routes({ 'GET /audit-events?resourceType=student': page([]) }));
    const { router } = renderApp('/compliance/audit?resourceType=student');
    fireEvent.click(
      first(await screen.findAllByRole('button', { name: 'Clear filters' }, FIRST_RENDER_WAIT)),
    );
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it('drops a filter value that is not valid instead of failing', async () => {
    const api = fakeApi(routes());
    renderApp('/compliance/audit?memberId=not-an-id&action=DROP');
    await screen.findByRole('list', { name: 'Audit events' }, FIRST_RENDER_WAIT);
    expect(api.callsTo('GET /audit-events')).toHaveLength(1);
  });

  it('exports the filtered set as a file', async () => {
    const api = fakeApi(
      routes({
        'GET /audit-events?resourceType=student': page([AUDIT_EVENT]),
        'POST /audit-events/export': ok({ ...CSV_FILE, rowCount: 10_000, truncated: true }),
      }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    renderApp('/compliance/audit?resourceType=student');
    fireEvent.click(await screen.findByRole('button', { name: 'Export CSV' }, FIRST_RENDER_WAIT));
    await waitFor(() =>
      expect(api.callsTo('POST /audit-events/export')[0]?.body).toEqual({
        resourceType: 'student',
      }),
    );
    expect(
      await screen.findByText(/Only the first 10,000 rows are in the file/),
    ).toBeInTheDocument();
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('says why an export was refused, never the server’s words', async () => {
    fakeApi(routes({ 'POST /audit-events/export': apiError('rate_limited') }));
    renderApp('/compliance/audit');
    fireEvent.click(await screen.findByRole('button', { name: 'Export CSV' }, FIRST_RENDER_WAIT));
    expect(
      await screen.findByText('Too many requests in a short time. Wait a minute and try again.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('says nothing is recorded yet, with a picture', async () => {
    fakeApi(routes({ 'GET /audit-events': page([]) }));
    renderApp('/compliance/audit');
    const heading = await screen.findByRole(
      'heading',
      { name: 'Nothing recorded yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(stateOf(heading))).not.toBeNull();
  });

  it('shows an error with a retry', async () => {
    fakeApi(routes({ 'GET /audit-events': apiError('internal') }));
    renderApp('/compliance/audit');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows the loading state while the log loads', async () => {
    fakeApi(routes({ 'GET /audit-events': 'never' }));
    renderApp('/compliance/audit');
    expect(
      await screen.findByRole('status', { name: 'Loading the audit log' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('keeps the audit log to the owner', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'branch_manager' })));
    renderApp('/compliance/audit');
    expect(
      await screen.findByRole(
        'heading',
        { name: 'You do not have access to this' },
        FIRST_RENDER_WAIT,
      ),
    ).toBeInTheDocument();
    expect(api.callsTo('GET /audit-events')).toHaveLength(0);
  });
});
