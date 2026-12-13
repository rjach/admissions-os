import { chooseOption, openMenu } from '@aos/ui/test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apiError,
  fakeApi,
  ok,
  OWNER_SESSION,
  RAW_SERVER_MESSAGE,
  sessionAs,
} from '@/test/fake-api';
import { FakeStorageRequest, lastStorageRequest } from '@/test/fake-storage';
import { renderApp } from '@/test/render-app';
import {
  checklistItem,
  checklistOf,
  DOCUMENT_ID,
  fileAiViewOf,
  findingOf,
  illustrationIn,
  ITEM_ID,
  LOOKUPS,
  NO_CHECKLIST,
  page,
  SECOND_ITEM_ID,
  STUDENT,
  STUDENT_ID,
  SYNTHETIC_VERSION,
} from '@/test/synthetic-records';

const STUDENT_PATH = `/students/${STUDENT_ID}`;
const PATH = `${STUDENT_PATH}/documents`;
const CHECKLIST = `GET ${STUDENT_PATH}/checklist`;
const TICKET = `POST ${STUDENT_PATH}/checklist/items/${ITEM_ID}/upload-ticket`;
const COMPLETE = `POST ${STUDENT_PATH}/documents/${DOCUMENT_ID}/complete`;
const CHECK = `GET ${STUDENT_PATH}/documents/${DOCUMENT_ID}/check`;

function uploadOutcome(outcome: string, rejectionReason: string | null = null) {
  return ok({ documentId: DOCUMENT_ID, studentId: STUDENT_ID, outcome, rejectionReason });
}
const SYNTHETIC_UPLOAD_URL = 'https://storage.synthetic.invalid/upload';

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STUDENT_PATH}`]: ok(STUDENT),
    [`GET /students/${STUDENT_ID}/agreements`]: page([]),
    [CHECKLIST]: ok(checklistOf()),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

function chooseFile(name = 'synthetic.pdf') {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('No file input on the page');
  fireEvent.change(input, {
    target: { files: [new File(['synthetic'], name, { type: 'application/pdf' })] },
  });
}

describe('student documents tab', () => {
  afterEach(() => {
    FakeStorageRequest.autoFinishWith = undefined;
    FakeStorageRequest.last = undefined;
  });

  it('says there is no checklist yet, with a picture and the way to build one', async () => {
    fakeApi(routes({ [CHECKLIST]: ok(NO_CHECKLIST) }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', { name: 'No checklist yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Build the checklist' })).toBeInTheDocument();
  });

  it('asks for the destination before the facts when the student has none', async () => {
    fakeApi(
      routes({
        [`GET ${STUDENT_PATH}`]: ok({ ...STUDENT, destinationCountry: null }),
        [CHECKLIST]: ok(NO_CHECKLIST),
      }),
    );
    renderApp(PATH);
    await screen.findByRole('heading', { name: 'Record the destination first' });
    expect(screen.queryByRole('button', { name: 'Build the checklist' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the profile' })).toHaveAttribute(
      'href',
      `${STUDENT_PATH}/profile`,
    );
  });

  it('builds the checklist from the facts chosen, leaving the rest not recorded', async () => {
    const api = fakeApi(
      routes({
        [CHECKLIST]: ok(NO_CHECKLIST),
        [`POST ${STUDENT_PATH}/checklist`]: ok({ studentId: STUDENT_ID, checklistId: 'c1' }),
      }),
    );
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Build the checklist' }));
    const dialog = await screen.findByRole('dialog', { name: 'Build the checklist' });
    await chooseOption(within(dialog).getByLabelText('How studies are funded'), 'Education loan');
    fireEvent.change(within(dialog).getByLabelText('Number of sponsors'), {
      target: { value: '2' },
    });
    fireEvent.click(
      within(within(dialog).getByRole('radiogroup', { name: 'Has received an offer' })).getByRole(
        'radio',
        { name: 'Yes' },
      ),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Build checklist' }));
    await waitFor(() => expect(api.callsTo(`POST ${STUDENT_PATH}/checklist`)).toHaveLength(1));
    const body = api.callsTo(`POST ${STUDENT_PATH}/checklist`)[0]?.body as {
      facts: Record<string, unknown>;
    };
    expect(body.facts['funding.route']).toBe('loan');
    expect(body.facts['sponsors.count']).toBe(2);
    expect(body.facts['offer.received']).toBe(true);
    expect(body.facts).not.toHaveProperty('marital_status');
  });

  it('refuses a count that is not a whole number before sending', async () => {
    const api = fakeApi(routes({ [CHECKLIST]: ok(NO_CHECKLIST) }));
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Build the checklist' }));
    const dialog = await screen.findByRole('dialog', { name: 'Build the checklist' });
    fireEvent.change(within(dialog).getByLabelText('Number of sponsors'), {
      target: { value: 'two' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Build checklist' }));
    expect(await within(dialog).findByText('Write a whole number, such as 2.')).toBeInTheDocument();
    expect(api.callsTo(`POST ${STUDENT_PATH}/checklist`)).toHaveLength(0);
  });

  it('groups the checklist by what needs doing and shows the return reason', async () => {
    fakeApi(
      routes({
        [CHECKLIST]: ok(
          checklistOf({
            items: [
              checklistItem({
                status: 'returned',
                statusReason: 'Synthetic reason: the last page is cut off.',
                currentDocument: SYNTHETIC_VERSION,
              }),
              checklistItem({
                id: SECOND_ITEM_ID,
                documentType: 'np.synthetic_marksheet',
                nameEn: 'Synthetic marksheet',
                status: 'approved',
              }),
            ],
          }),
        ),
      }),
    );
    renderApp(PATH);
    const needsFile = await screen.findByRole('list', { name: 'Needs a file' });
    expect(within(needsFile).getByText('Synthetic passport')).toBeInTheDocument();
    expect(within(needsFile).getByText('Returned')).toBeInTheDocument();
    expect(
      within(needsFile).getByText('Synthetic reason: the last page is cut off.'),
    ).toBeInTheDocument();
    const settled = screen.getByRole('list', { name: 'Settled' });
    expect(within(settled).getByText('Synthetic marksheet')).toBeInTheDocument();
  });

  it('says plainly when a country pack is past its review date', async () => {
    fakeApi(
      routes({
        [CHECKLIST]: ok(
          checklistOf({
            packVersions: [
              {
                code: 'au',
                version: '0.1.0',
                status: 'released',
                nextReview: '2026-11-01',
                isPastReview: true,
              },
            ],
          }),
        ),
      }),
    );
    renderApp(PATH);
    expect(await screen.findByText(/Past its review date: au\./)).toBeInTheDocument();
  });

  it('uploads a file straight to storage with the ticket, then waits for its check', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeStorageRequest);
    FakeStorageRequest.autoFinishWith = 200;
    const api = fakeApi(
      routes({
        [TICKET]: ok({
          documentId: DOCUMENT_ID,
          uploadUrl: SYNTHETIC_UPLOAD_URL,
          fields: { signature: 'synthetic' },
        }),
        [COMPLETE]: uploadOutcome('pending'),
        [CHECK]: uploadOutcome('clean'),
      }),
    );
    renderApp(PATH);
    await screen.findByRole('button', { name: 'Upload' });
    chooseFile();
    expect(await screen.findByText('Synthetic passport uploaded and checked')).toBeInTheDocument();
    expect(lastStorageRequest().url).toBe(SYNTHETIC_UPLOAD_URL);
    expect(lastStorageRequest().body?.get('signature')).toBe('synthetic');
    expect(api.callsTo(COMPLETE)).toHaveLength(1);
    expect(api.callsTo(CHECK)).toHaveLength(1);
    // The checklist is read again so the new status shows.
    await waitFor(() => expect(api.callsTo(CHECKLIST).length).toBeGreaterThan(1));
  });

  it('says why the upload check refused a file, in words about the file only', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeStorageRequest);
    FakeStorageRequest.autoFinishWith = 200;
    fakeApi(
      routes({
        [TICKET]: ok({ documentId: DOCUMENT_ID, uploadUrl: SYNTHETIC_UPLOAD_URL, fields: {} }),
        [COMPLETE]: uploadOutcome('pending'),
        [CHECK]: uploadOutcome('rejected', 'type'),
      }),
    );
    renderApp(PATH);
    await screen.findByRole('button', { name: 'Upload' });
    chooseFile('synthetic.txt');
    expect(await screen.findByText(/not a PDF, JPEG, PNG or HEIC file/)).toBeInTheDocument();
  });

  it('runs the check once more when it could not finish', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeStorageRequest);
    FakeStorageRequest.autoFinishWith = 200;
    const api = fakeApi(
      routes({
        [TICKET]: ok({ documentId: DOCUMENT_ID, uploadUrl: SYNTHETIC_UPLOAD_URL, fields: {} }),
        [COMPLETE]: uploadOutcome('pending'),
        [CHECK]: uploadOutcome('failed'),
      }),
    );
    renderApp(PATH);
    await screen.findByRole('button', { name: 'Upload' });
    chooseFile();
    expect(await screen.findByText(/The check could not finish/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(api.callsTo(COMPLETE)).toHaveLength(2));
  });

  it('says when file storage is not set up, without the server’s words', async () => {
    fakeApi(routes({ [TICKET]: apiError('storage_not_configured') }));
    renderApp(PATH);
    await screen.findByRole('button', { name: 'Upload' });
    chooseFile();
    expect(await screen.findByText(/File storage is not set up yet/)).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('marks a document not applicable with the reason written', async () => {
    const api = fakeApi(
      routes({
        [`POST ${STUDENT_PATH}/checklist/items/${ITEM_ID}/not-applicable`]: ok({
          studentId: STUDENT_ID,
          itemId: ITEM_ID,
        }),
      }),
    );
    renderApp(PATH);
    openMenu(await screen.findByRole('button', { name: 'Manage Synthetic passport' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark not applicable' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('Why it does not apply'), {
      target: { value: 'Synthetic reason: not needed for this student.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark not applicable' }));
    await waitFor(() =>
      expect(
        api.callsTo(`POST ${STUDENT_PATH}/checklist/items/${ITEM_ID}/not-applicable`)[0]?.body,
      ).toEqual({
        reason: 'Synthetic reason: not needed for this student.',
      }),
    );
  });

  it('opens the current version in a new tab through a short-lived link', async () => {
    const replace = vi.fn();
    const tab = { opener: {}, location: { replace }, close: vi.fn() };
    const open = vi.fn(() => tab);
    vi.stubGlobal('open', open);
    fakeApi(
      routes({
        [CHECKLIST]: ok(
          checklistOf({
            items: [checklistItem({ status: 'uploaded', currentDocument: SYNTHETIC_VERSION })],
          }),
        ),
        [`POST ${STUDENT_PATH}/documents/${DOCUMENT_ID}/download-link`]: ok({
          documentId: DOCUMENT_ID,
          url: 'https://storage.synthetic.invalid/download',
          expiresInSeconds: 120,
        }),
      }),
    );
    const { router } = renderApp(PATH);
    openMenu(await screen.findByRole('button', { name: 'Manage Synthetic passport' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open the current version' }));
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('https://storage.synthetic.invalid/download'),
    );
    expect(tab.opener).toBeNull();
    expect(router.state.location.href).not.toContain('storage.synthetic.invalid');
  });

  it('shows the no-access state to a role that cannot read documents', async () => {
    fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'finance' })) }));
    renderApp(PATH);
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
  });

  it('shows an error with a retry when the checklist cannot load', async () => {
    fakeApi(routes({ [CHECKLIST]: apiError('internal') }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', { name: 'Something went wrong' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText(RAW_SERVER_MESSAGE)).not.toBeInTheDocument();
  });

  it('names undecided documents and the facts they need as the facts form does', async () => {
    fakeApi(
      routes({
        [CHECKLIST]: ok(
          checklistOf({
            undetermined: [
              {
                ruleId: 'np.synthetic_rule_bachelor',
                documentType: 'np.bachelor',
                nameEn: 'np.bachelor',
                missingFacts: ['education.bachelor_completed'],
              },
            ],
          }),
        ),
      }),
    );
    renderApp(PATH);
    expect(
      await screen.findByText("Bachelor's transcript, provisional or degree certificate"),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Facts to record: Has completed a bachelor’s degree'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/np\.bachelor/)).not.toBeInTheDocument();
  });

  it('lists the file’s findings with the disclaimer', async () => {
    fakeApi(
      routes({
        [`GET ${STUDENT_PATH}/document-ai`]: ok(fileAiViewOf()),
        [`GET ${STUDENT_PATH}/findings?status=open`]: page([findingOf()]),
      }),
    );
    renderApp(PATH);
    expect(
      await screen.findByText(
        'The surname differs between Synthetic passport and Citizenship certificate.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/They do not check whether a document is authentic/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run consistency check' })).toBeInTheDocument();
  });

  it('keeps uploads working when the findings cannot be loaded', async () => {
    fakeApi(routes({ [`GET ${STUDENT_PATH}/document-ai`]: apiError('internal') }));
    renderApp(PATH);
    expect(
      await screen.findByRole('heading', { name: 'Could not load the findings' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument();
  });

  it('tells a counsellor the findings are for file reviewers', async () => {
    fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'counsellor' })) }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', {
      name: 'Document checks are for file reviewers',
    });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });
});
