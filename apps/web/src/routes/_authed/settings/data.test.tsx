import {
  ORGANISATION_EXPORT_EXCLUSION_KINDS,
  ORGANISATION_EXPORT_EXCLUSIONS,
  ORGANISATION_SUSPENDED_MESSAGE,
  SUPPORT_CONTACT,
  SUPPORT_EMAIL_HREF,
  SUPPORT_PHONE_HREF,
} from '@aos/shared';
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
import { illustrationIn, page } from '@/test/synthetic-records';
import {
  DELETION_REQUEST_ID,
  deletionRequest,
  EXPORT_REQUEST_ID,
  exportRequest,
  RETENTION,
} from '@/test/synthetic-settings';

const FIRST_RENDER_WAIT = { timeout: 3000 };
/** Longer than the five-second poll while an export is prepared. */
const POLL_WAIT = { timeout: 8000 };
const REQUESTS = 'GET /organisation-data-requests';
const RETENTION_GET = 'GET /retention-schedule';
const EXPORT = 'POST /organisation-data-requests/export';
const DOWNLOAD = `POST /organisation-data-requests/${EXPORT_REQUEST_ID}/download`;
const DELETION = 'POST /organisation-data-requests/deletion';
const WITHDRAW = `POST /organisation-data-requests/${DELETION_REQUEST_ID}/withdraw`;
const CHANGED = (requestId: string) => ok({ requestId });
const SYNTHETIC_LINK = 'https://files.synthetic.invalid/export.zip';

function routes(overrides: Record<string, unknown> = {}, session = OWNER_SESSION) {
  return {
    'GET /auth/session': ok(session),
    [REQUESTS]: page([exportRequest()]),
    [RETENTION_GET]: ok(RETENTION),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

describe('the data page', () => {
  it('shows the loading state while it loads', async () => {
    fakeApi(routes({ [REQUESTS]: 'never' }));
    renderApp('/settings/data');
    expect(
      await screen.findByRole('status', { name: 'Loading data settings' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows the error state without the server’s words', async () => {
    fakeApi(routes({ [RETENTION_GET]: apiError('internal') }));
    renderApp('/settings/data');
    expect(
      await screen.findByRole('heading', { name: 'Something went wrong' }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows no access to a counsellor', async () => {
    fakeApi(routes({}, sessionAs({ role: 'counsellor' })));
    renderApp('/settings/data');
    expect(
      await screen.findByRole('heading', { name: /do not have access/ }, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('shows a branch manager the retention schedule only', async () => {
    const api = fakeApi(routes({}, sessionAs({ role: 'branch_manager' })));
    renderApp('/settings/data');
    expect(await screen.findByText('Synthetic records', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Request an export' })).not.toBeInTheDocument();
    expect(api.callsTo(REQUESTS)).toHaveLength(0);
  });

  it('lets a keyboard reach the retention table to scroll it on a phone', async () => {
    fakeApi(routes());
    renderApp('/settings/data');
    expect(
      await screen.findByRole('region', { name: 'Retention schedule' }, FIRST_RENDER_WAIT),
    ).toHaveAttribute('tabindex', '0');
  });

  it('says plainly that the retention schedule is not applied yet', async () => {
    fakeApi(routes());
    renderApp('/settings/data');
    expect(
      await screen.findByText(/Automatic deletion is not built yet/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText(/You cannot change this schedule/)).toBeInTheDocument();
  });

  it('says there are no requests yet, with a picture', async () => {
    fakeApi(routes({ [REQUESTS]: page([]) }));
    renderApp('/settings/data');
    const heading = await screen.findByRole(
      'heading',
      { name: 'No requests yet' },
      FIRST_RENDER_WAIT,
    );
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });
});

describe('the full export', () => {
  it('says what the export leaves out and how long its link lasts', async () => {
    fakeApi(routes());
    renderApp('/settings/data');
    expect(
      await screen.findByText(/Sensitive values kept sealed/, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.getByText(/Each download link works for 5 minutes/)).toBeInTheDocument();
    expect(screen.getByText(/recorded in your audit log/)).toBeInTheDocument();
  });

  it('lists every exclusion from the shared list the export manifest uses, with its reason', async () => {
    fakeApi(routes());
    renderApp('/settings/data');
    const list = await screen.findByRole('list', { name: 'What it leaves out' }, FIRST_RENDER_WAIT);
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(ORGANISATION_EXPORT_EXCLUSION_KINDS.length);
    for (const kind of ORGANISATION_EXPORT_EXCLUSION_KINDS) {
      const { what, why } = ORGANISATION_EXPORT_EXCLUSIONS[kind];
      expect(within(list).getByText(`${what} ${why}`)).toBeInTheDocument();
    }
  });

  it('asks for an export only after a confirmation', async () => {
    const api = fakeApi(routes({ [REQUESTS]: page([]), [EXPORT]: CHANGED(EXPORT_REQUEST_ID) }));
    renderApp('/settings/data');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Request an export' }, FIRST_RENDER_WAIT),
    );
    const dialog = within(
      await screen.findByRole('alertdialog', { name: 'Request a full export?' }),
    );
    expect(api.callsTo(EXPORT)).toHaveLength(0);
    fireEvent.click(dialog.getByRole('button', { name: 'Request export' }));
    await waitFor(() => expect(api.callsTo(EXPORT)[0]?.body).toEqual({}));
    expect(await screen.findByText('Export requested')).toBeInTheDocument();
  });

  async function openExport() {
    fireEvent.click(
      await screen.findByRole('button', { name: 'Request an export' }, FIRST_RENDER_WAIT),
    );
    return within(await screen.findByRole('alertdialog', { name: 'Request a full export?' }));
  }

  it('leaves sealed values out unless the box is ticked', async () => {
    fakeApi(routes({ [REQUESTS]: page([]) }));
    renderApp('/settings/data');
    const dialog = await openExport();
    expect(dialog.getByRole('checkbox', { name: /^Include sealed values/ })).not.toBeChecked();
    expect(
      dialog.queryByLabelText('Type the organisation’s name to confirm'),
    ).not.toBeInTheDocument();
  });

  it('warns and asks for the name again before including sealed values', async () => {
    const api = fakeApi(routes({ [REQUESTS]: page([]), [EXPORT]: CHANGED(EXPORT_REQUEST_ID) }));
    renderApp('/settings/data');
    const dialog = await openExport();
    fireEvent.click(dialog.getByRole('checkbox', { name: /^Include sealed values/ }));
    expect(dialog.getByText(/will contain these values unencrypted/)).toBeInTheDocument();
    expect(
      dialog.getByText(/recorded in your audit log as a sensitive export/),
    ).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText('Type the organisation’s name to confirm'), {
      target: { value: 'Another Consultancy' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Request export' }));
    expect(await dialog.findByText(/Type Synthetic Consultancy exactly/)).toBeInTheDocument();
    expect(api.callsTo(EXPORT)).toHaveLength(0);
    fireEvent.change(dialog.getByLabelText('Type the organisation’s name to confirm'), {
      target: { value: ' Synthetic Consultancy ' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Request export' }));
    await waitFor(() =>
      expect(api.callsTo(EXPORT)[0]?.body).toEqual({
        includeSealedValues: true,
        confirmOrganisationName: 'Synthetic Consultancy',
      }),
    );
  });

  it('requests the export with sealed values when Enter is pressed in the name', async () => {
    const api = fakeApi(routes({ [REQUESTS]: page([]), [EXPORT]: CHANGED(EXPORT_REQUEST_ID) }));
    renderApp('/settings/data');
    const dialog = await openExport();
    fireEvent.click(dialog.getByRole('checkbox', { name: /^Include sealed values/ }));
    const name = dialog.getByLabelText('Type the organisation’s name to confirm');
    fireEvent.change(name, { target: { value: 'Synthetic Consultancy' } });
    // Enter in a form's only text field submits it; jsdom does not, so submit as Enter would.
    const form = name.closest('form');
    expect(form).not.toBeNull();
    if (form) fireEvent.submit(form);
    await waitFor(() =>
      expect(api.callsTo(EXPORT)[0]?.body).toEqual({
        includeSealedValues: true,
        confirmOrganisationName: 'Synthetic Consultancy',
      }),
    );
  });

  it('clears the mismatch message as the name is corrected', async () => {
    fakeApi(routes({ [REQUESTS]: page([]) }));
    renderApp('/settings/data');
    const dialog = await openExport();
    fireEvent.click(dialog.getByRole('checkbox', { name: /^Include sealed values/ }));
    const name = dialog.getByLabelText('Type the organisation’s name to confirm');
    fireEvent.change(name, { target: { value: 'Another Consultancy' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Request export' }));
    expect(await dialog.findByText(/Type Synthetic Consultancy exactly/)).toBeInTheDocument();
    fireEvent.change(name, { target: { value: 'Synthetic' } });
    expect(dialog.queryByText(/Type Synthetic Consultancy exactly/)).not.toBeInTheDocument();
  });

  it('says the name did not match when the API refuses it', async () => {
    fakeApi(routes({ [REQUESTS]: page([]), [EXPORT]: apiError('invalid_input') }));
    renderApp('/settings/data');
    const dialog = await openExport();
    fireEvent.click(dialog.getByRole('checkbox', { name: /^Include sealed values/ }));
    fireEvent.change(dialog.getByLabelText('Type the organisation’s name to confirm'), {
      target: { value: 'Synthetic Consultancy' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Request export' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(/The name does not match/);
  });

  it('marks an export that includes sealed values', async () => {
    fakeApi(routes({ [REQUESTS]: page([exportRequest({ includesSealedValues: true })]) }));
    renderApp('/settings/data');
    expect(
      await screen.findByText('Includes sealed values', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
  });

  it('gives the suspension sentence when the export is refused for it', async () => {
    fakeApi(routes({ [REQUESTS]: page([]), [EXPORT]: apiError('organisation_suspended') }));
    renderApp('/settings/data');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Request an export' }, FIRST_RENDER_WAIT),
    );
    const dialog = within(await screen.findByRole('alertdialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Request export' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(ORGANISATION_SUSPENDED_MESSAGE);
  });

  it(
    'asks again while an export is prepared and offers Download once it is ready',
    async () => {
      const api = fakeApi(
        routes({ [REQUESTS]: page([exportRequest({ status: 'in_progress', exportFile: null })]) }),
      );
      renderApp('/settings/data');
      expect(await screen.findByText('Being prepared', {}, FIRST_RENDER_WAIT)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Export being prepared' })).toBeDisabled();
      api.answer(REQUESTS, page([exportRequest()]));
      expect(
        await screen.findByRole('button', { name: /^Download the export/ }, POLL_WAIT),
      ).toBeInTheDocument();
    },
    POLL_WAIT.timeout + 2000,
  );

  it('opens the export through a short-lived link in a new tab', async () => {
    const tab = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    const api = fakeApi(
      routes({
        [DOWNLOAD]: ok({
          requestId: EXPORT_REQUEST_ID,
          url: SYNTHETIC_LINK,
          expiresInSeconds: 300,
        }),
      }),
    );
    renderApp('/settings/data');
    fireEvent.click(
      await screen.findByRole('button', { name: /^Download the export/ }, FIRST_RENDER_WAIT),
    );
    await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(SYNTHETIC_LINK));
    expect(tab.opener).toBeNull();
    expect(api.callsTo(DOWNLOAD)[0]?.body).toEqual({});
  });

  it('says an expired export’s file was deleted, with no Download', async () => {
    fakeApi(
      routes({ [REQUESTS]: page([exportRequest({ status: 'completed', exportFile: null })]) }),
    );
    renderApp('/settings/data');
    expect(
      await screen.findByText('Expired, file deleted', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Download the export/ })).not.toBeInTheDocument();
  });
});

describe('the deletion request', () => {
  async function openDeletion() {
    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: 'Ask to delete the organisation' },
        FIRST_RENDER_WAIT,
      ),
    );
    return within(
      await screen.findByRole('alertdialog', { name: 'Ask to delete your organisation?' }),
    );
  }

  it('gives Admissions OS support’s email and phone to ask about a deletion request', async () => {
    fakeApi(routes());
    renderApp('/settings/data');
    const section = (
      await screen.findByRole('heading', { name: 'Delete the organisation' }, FIRST_RENDER_WAIT)
    ).closest('section');
    if (!section) throw new Error('the deletion heading is in a section');
    expect(within(section).getByText(/To ask about a deletion request/)).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: SUPPORT_CONTACT.email })).toHaveAttribute(
      'href',
      SUPPORT_EMAIL_HREF,
    );
    expect(within(section).getByRole('link', { name: SUPPORT_CONTACT.phone })).toHaveAttribute(
      'href',
      SUPPORT_PHONE_HREF,
    );
  });

  it('says nothing is deleted at once', async () => {
    fakeApi(routes());
    renderApp('/settings/data');
    const dialog = await openDeletion();
    expect(dialog.getByText(/Nothing is deleted now/)).toBeInTheDocument();
    expect(dialog.getByText(/due date 30 days from today/)).toBeInTheDocument();
  });

  it('says to export first, and which values are in no document file', async () => {
    fakeApi(routes());
    renderApp('/settings/data');
    const dialog = await openDeletion();
    expect(dialog.getByText(/Export your records first/)).toBeInTheDocument();
    expect(
      dialog.getByText(
        /Visa refusals, health examinations, funds amounts, visa history and checklist facts are in no document file/,
      ),
    ).toBeInTheDocument();
  });

  it('says a late request is late on our side', async () => {
    fakeApi(routes({ [REQUESTS]: page([deletionRequest({ overdue: true })]) }));
    renderApp('/settings/data');
    expect(
      await screen.findByText('Admissions OS has not completed this yet', {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(screen.queryByText('Overdue')).not.toBeInTheDocument();
  });

  it('refuses a name that does not match, without asking the API', async () => {
    const api = fakeApi(routes());
    renderApp('/settings/data');
    const dialog = await openDeletion();
    fireEvent.change(dialog.getByLabelText('Type the organisation’s name to confirm'), {
      target: { value: 'Another Consultancy' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Record the request' }));
    expect(await dialog.findByText(/Type Synthetic Consultancy exactly/)).toBeInTheDocument();
    expect(api.callsTo(DELETION)).toHaveLength(0);
  });

  it('records the request when Enter is pressed in the name', async () => {
    const api = fakeApi(routes({ [DELETION]: CHANGED(DELETION_REQUEST_ID) }));
    renderApp('/settings/data');
    const dialog = await openDeletion();
    const name = dialog.getByLabelText('Type the organisation’s name to confirm');
    fireEvent.change(name, { target: { value: 'Synthetic Consultancy' } });
    // Enter in a form's only text field submits it; jsdom does not, so submit as Enter would.
    const form = name.closest('form');
    expect(form).not.toBeNull();
    if (form) fireEvent.submit(form);
    await waitFor(() =>
      expect(api.callsTo(DELETION)[0]?.body).toEqual({
        confirmOrganisationName: 'Synthetic Consultancy',
      }),
    );
    expect(await screen.findByText('Deletion request recorded')).toBeInTheDocument();
  });

  it('clears the mismatch message as the name is corrected', async () => {
    fakeApi(routes());
    renderApp('/settings/data');
    const dialog = await openDeletion();
    const name = dialog.getByLabelText('Type the organisation’s name to confirm');
    fireEvent.change(name, { target: { value: 'Another Consultancy' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Record the request' }));
    expect(await dialog.findByText(/Type Synthetic Consultancy exactly/)).toBeInTheDocument();
    fireEvent.change(name, { target: { value: 'Synthetic' } });
    expect(dialog.queryByText(/Type Synthetic Consultancy exactly/)).not.toBeInTheDocument();
  });

  it('records the request with the typed name', async () => {
    const api = fakeApi(routes({ [DELETION]: CHANGED(DELETION_REQUEST_ID) }));
    renderApp('/settings/data');
    const dialog = await openDeletion();
    fireEvent.change(dialog.getByLabelText('Type the organisation’s name to confirm'), {
      target: { value: ' Synthetic Consultancy ' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Record the request' }));
    await waitFor(() =>
      expect(api.callsTo(DELETION)[0]?.body).toEqual({
        confirmOrganisationName: 'Synthetic Consultancy',
      }),
    );
    expect(await screen.findByText('Deletion request recorded')).toBeInTheDocument();
  });

  it('shows an open request’s due date and withdraws it after a confirmation', async () => {
    const api = fakeApi(
      routes({ [REQUESTS]: page([deletionRequest()]), [WITHDRAW]: CHANGED(DELETION_REQUEST_ID) }),
    );
    renderApp('/settings/data');
    expect(
      await screen.findByText(/Due 8 Jan 2027. Nothing has been deleted./, {}, FIRST_RENDER_WAIT),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Ask to delete the organisation' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Withdraw the deletion request/ }));
    const dialog = within(
      await screen.findByRole('alertdialog', { name: 'Withdraw the deletion request?' }),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(api.callsTo(WITHDRAW)).toHaveLength(1));
  });
});
