import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION, sessionAs } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  APPLICATION_ID,
  DOCUMENT_ID,
  illustrationIn,
  ITEM_ID,
  LOOKUPS,
  PROVIDER_ID,
  SECOND_ITEM_ID,
  STAGES_PATH,
  stagesOf,
  STUDENT_ID,
} from '@/test/synthetic-records';

const PATH = `/applications/${APPLICATION_ID}/pack`;
const STUDENT_PATH = `/students/${STUDENT_ID}`;
const SYNTHETIC_PASSPORT = 'SYNTHETIC-PASSPORT-000';

function field(key: string, value: string | null, sensitive = false) {
  return { key, value, sensitive, isSet: sensitive || value !== null };
}

function packOf(overrides: Record<string, unknown> = {}) {
  return {
    applicationId: APPLICATION_ID,
    studentId: STUDENT_ID,
    provider: {
      id: PROVIDER_ID,
      name: 'Synthetic Institute of Study',
      portalUrl: 'https://portal.synthetic.invalid',
    },
    providerGates: [],
    fileApproved: true,
    fields: [
      field('student.full_name', 'Synthetic Student'),
      field('student.date_of_birth', null, true),
      field('student.passport_number', null, true),
      field('student.email', 'student@synthetic.invalid'),
      field('student.phone', '+977 000 000 0001'),
      field('course.name', 'Synthetic Master of Testing'),
      field('course.code', null),
      field('course.intake', '2027-07'),
      field('provider.registration_code', 'SYNTH-000'),
      field('application.external_reference', null),
    ],
    documents: [
      {
        documentId: DOCUMENT_ID,
        checklistItemId: ITEM_ID,
        documentType: 'np.passport',
        nameEn: 'Synthetic passport',
        fileName: '01-np.passport.pdf',
        format: 'pdf',
        pages: 2,
        bytes: 204_800,
      },
    ],
    outstanding: [
      {
        checklistItemId: SECOND_ITEM_ID,
        documentType: 'np.transcript',
        nameEn: 'Synthetic transcript',
        status: 'returned',
      },
    ],
    ...overrides,
  };
}

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STAGES_PATH}`]: ok(stagesOf()),
    [`GET /applications/${APPLICATION_ID}/pack`]: ok(packOf()),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

function stubClipboard() {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

describe('application pack', () => {
  it('lists the fields in order, each with its own copy button', async () => {
    const writeText = stubClipboard();
    fakeApi(routes());
    renderApp(PATH);
    const fields = await screen.findByRole('list', { name: 'Fields' });
    const labels = within(fields)
      .getAllByRole('listitem')
      .map((row) => row.firstElementChild?.textContent);
    expect(labels.slice(0, 3)).toEqual(['Full name', 'Date of birth (AD)', 'Passport number']);
    fireEvent.click(within(fields).getByRole('button', { name: 'Copy the course' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Synthetic Master of Testing'));
    expect(within(fields).getByText('July 2027')).toBeInTheDocument();
  });

  it('says it sends nothing, and opens the portal in a new tab only', async () => {
    fakeApi(routes());
    renderApp(PATH);
    expect(
      await screen.findByText(/Nothing is sent, submitted or signed in to/),
    ).toBeInTheDocument();
    const portal = screen.getByRole('link', { name: 'Open the provider’s portal' });
    expect(portal).toHaveAttribute('target', '_blank');
    expect(portal).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('keeps the passport number masked until asked, through the audited reveal', async () => {
    const writeText = stubClipboard();
    const api = fakeApi(
      routes({
        [`POST ${STUDENT_PATH}/reveal/passport-number`]: ok({
          studentId: STUDENT_ID,
          field: 'passportNumber',
          value: SYNTHETIC_PASSPORT,
        }),
      }),
    );
    renderApp(PATH);
    const show = await screen.findByRole('button', { name: 'Show the passport number' });
    expect(screen.queryByText(SYNTHETIC_PASSPORT)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Copy the passport number' }),
    ).not.toBeInTheDocument();
    fireEvent.click(show);
    expect(await screen.findByText(SYNTHETIC_PASSPORT)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy the passport number' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SYNTHETIC_PASSPORT));
    expect(api.callsTo(`POST ${STUDENT_PATH}/reveal/passport-number`)).toHaveLength(1);
  });

  it('opens a document through a short-lived link', async () => {
    const replace = vi.fn();
    vi.stubGlobal(
      'open',
      vi.fn(() => ({ opener: {}, location: { replace }, close: vi.fn() })),
    );
    const api = fakeApi(
      routes({
        [`POST ${STUDENT_PATH}/documents/${DOCUMENT_ID}/download-link`]: ok({
          documentId: DOCUMENT_ID,
          url: 'https://storage.synthetic.invalid/d',
          expiresInSeconds: 120,
        }),
      }),
    );
    renderApp(PATH);
    const documents = await screen.findByRole('list', { name: 'Documents' });
    expect(within(documents).getByText('01-np.passport.pdf')).toBeInTheDocument();
    expect(within(documents).getByText('PDF · 2 pages · 200 KB')).toBeInTheDocument();
    fireEvent.click(within(documents).getByRole('button', { name: 'Open' }));
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('https://storage.synthetic.invalid/d'),
    );
    expect(api.callsTo(`POST ${STUDENT_PATH}/documents/${DOCUMENT_ID}/download-link`)).toHaveLength(
      1,
    );
  });

  it('lists what is still outstanding, by checklist status', async () => {
    fakeApi(routes());
    renderApp(PATH);
    const outstanding = await screen.findByRole('list', { name: 'Outstanding documents' });
    expect(within(outstanding).getByText('Synthetic transcript')).toBeInTheDocument();
    expect(within(outstanding).getByText('Returned')).toBeInTheDocument();
  });

  it('shows empty documents with a picture and the way to them', async () => {
    fakeApi(
      routes({ [`GET /applications/${APPLICATION_ID}/pack`]: ok(packOf({ documents: [] })) }),
    );
    renderApp(PATH);
    const heading = await screen.findByRole('heading', { name: 'No approved documents yet' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('warns when the provider is closed and the file approval does not count', async () => {
    fakeApi(
      routes({
        [`GET /applications/${APPLICATION_ID}/pack`]: ok(
          packOf({ providerGates: ['registration_missing'], fileApproved: false }),
        ),
      }),
    );
    renderApp(PATH);
    expect(
      await screen.findByText('No registration check is recorded for this provider.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/file approval does not count at the moment/)).toBeInTheDocument();
  });

  it('shows a not-found state for an application outside the person’s scope', async () => {
    fakeApi(routes({ [`GET /applications/${APPLICATION_ID}/pack`]: apiError('not_found') }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', {
      name: 'This application is not available',
    });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });

  it('tells front desk they have no access, without asking the API', async () => {
    const api = fakeApi(routes({ 'GET /auth/session': ok(sessionAs({ role: 'front_desk' })) }));
    renderApp(PATH);
    expect(
      await screen.findByRole('heading', { name: 'You do not have access to this' }),
    ).toBeInTheDocument();
    expect(api.callsTo(`GET /applications/${APPLICATION_ID}/pack`)).toHaveLength(0);
  });
});
