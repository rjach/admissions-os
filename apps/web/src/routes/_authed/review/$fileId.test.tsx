import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, fakeApi, ok, OWNER_SESSION } from '@/test/fake-api';
import { renderApp } from '@/test/render-app';
import {
  checklistItem,
  checklistOf,
  DOCUMENT_ID,
  fileAiViewOf,
  illustrationIn,
  LOOKUPS,
  page,
  SECOND_ITEM_ID,
  STUDENT,
  STUDENT_ID,
  SYNTHETIC_VERSION,
} from '@/test/synthetic-records';

const PATH = `/review/${STUDENT_ID}`;
const STUDENT_PATH = `/students/${STUDENT_ID}`;
const DOCUMENT_PATH = `${STUDENT_PATH}/documents/${DOCUMENT_ID}`;

const WAITING = checklistOf({
  fileReviewState: 'documents_awaiting_review',
  items: [
    checklistItem({
      id: SECOND_ITEM_ID,
      nameEn: 'Synthetic marksheet',
      documentType: 'np.synthetic_marksheet',
      status: 'approved',
    }),
    checklistItem({ status: 'uploaded', currentDocument: SYNTHETIC_VERSION }),
  ],
});

function routes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /auth/session': ok(OWNER_SESSION),
    ...LOOKUPS,
    [`GET ${STUDENT_PATH}`]: ok(STUDENT),
    [`GET ${STUDENT_PATH}/checklist`]: ok(WAITING),
    ...overrides,
  } as Parameters<typeof fakeApi>[0];
}

const changed = ok({ studentId: STUDENT_ID, documentId: DOCUMENT_ID });

describe('review of one file', () => {
  it('opens on the first document waiting for review, beside the file’s list', async () => {
    fakeApi(routes());
    renderApp(PATH);
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Synthetic passport' }),
    ).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Documents in this file' });
    expect(within(nav).getByRole('link', { name: /Synthetic passport/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('approves the current version of a document', async () => {
    const api = fakeApi(routes({ [`POST ${DOCUMENT_PATH}/approve`]: changed }));
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve document' }));
    await waitFor(() => expect(api.callsTo(`POST ${DOCUMENT_PATH}/approve`)).toHaveLength(1));
    expect(await screen.findByText('Synthetic passport approved')).toBeInTheDocument();
  });

  it('returns a document only with a reason, and sends that reason', async () => {
    const api = fakeApi(routes({ [`POST ${DOCUMENT_PATH}/return`]: changed }));
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Return with a reason' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return document' }));
    expect(await within(dialog).findByText('Write the reason.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Reason the student reads'), {
      target: { value: 'Synthetic reason: the last page is cut off.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return document' }));
    await waitFor(() =>
      expect(api.callsTo(`POST ${DOCUMENT_PATH}/return`)[0]?.body).toEqual({
        reason: 'Synthetic reason: the last page is cut off.',
      }),
    );
  });

  it('explains wording the API refuses in a return reason', async () => {
    fakeApi(
      routes({
        [`POST ${DOCUMENT_PATH}/return`]: apiError('invalid_input', [
          { path: 'body.reason', message: 'x' },
        ]),
      }),
    );
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Return with a reason' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText('Reason the student reads'), {
      target: { value: 'Synthetic reason with refused wording.' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Return document' }));
    expect(
      await within(dialog).findByText(/Say what is missing or what differs/),
    ).toBeInTheDocument();
  });

  it('shows the findings disclaimer beside the document, never a verdict', async () => {
    fakeApi(
      routes({
        [`GET ${STUDENT_PATH}/document-ai`]: ok(fileAiViewOf()),
        [`GET ${STUDENT_PATH}/findings?documentId=${DOCUMENT_ID}&status=open`]: page([]),
      }),
    );
    renderApp(PATH);
    await screen.findByRole('heading', { name: 'No open findings' });
    expect(
      screen.getByText(/They do not check whether a document is authentic/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/fake|fraud|forged/i)).not.toBeInTheDocument();
  });

  it('opens a PDF in a new tab, never in the address of this page', async () => {
    const replace = vi.fn();
    vi.stubGlobal(
      'open',
      vi.fn(() => ({ opener: {}, location: { replace }, close: vi.fn() })),
    );
    fakeApi(
      routes({
        [`POST ${DOCUMENT_PATH}/download-link`]: ok({
          documentId: DOCUMENT_ID,
          url: 'https://storage.synthetic.invalid/d',
          expiresInSeconds: 120,
        }),
        [`POST ${DOCUMENT_PATH}/start-review`]: changed,
      }),
    );
    const { router } = renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Open in a new tab' }));
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('https://storage.synthetic.invalid/d'),
    );
    expect(router.state.location.href).not.toContain('storage.synthetic.invalid');
  });

  it('approves the whole file only after confirming, when every document is settled', async () => {
    const api = fakeApi(
      routes({
        [`GET ${STUDENT_PATH}/checklist`]: ok(
          checklistOf({
            fileReviewState: 'ready_for_approval',
            items: [checklistItem({ status: 'approved', currentDocument: SYNTHETIC_VERSION })],
          }),
        ),
        [`POST ${STUDENT_PATH}/file-approval`]: ok({ studentId: STUDENT_ID, approvalId: 'a1' }),
      }),
    );
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve the file' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Approve the file of Synthetic Student?',
    });
    expect(api.callsTo(`POST ${STUDENT_PATH}/file-approval`)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve the file' }));
    await waitFor(() => expect(api.callsTo(`POST ${STUDENT_PATH}/file-approval`)).toHaveLength(1));
  });

  it('says why the file cannot be approved when the API refuses', async () => {
    fakeApi(
      routes({
        [`GET ${STUDENT_PATH}/checklist`]: ok(
          checklistOf({ fileReviewState: 'ready_for_approval' }),
        ),
        [`POST ${STUDENT_PATH}/file-approval`]: apiError('conflict', [
          { path: 'file', message: 'open_findings' },
        ]),
      }),
    );
    renderApp(PATH);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve the file' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve the file' }));
    expect(
      await within(dialog).findByText('Some findings are still open. Look at each one first.'),
    ).toBeInTheDocument();
  });

  it('keeps file approval unavailable until every document is settled', async () => {
    fakeApi(routes());
    renderApp(PATH);
    expect(await screen.findByRole('button', { name: 'Approve the file' })).toBeDisabled();
    expect(
      screen.getByText('Possible once every document is approved or not applicable.'),
    ).toBeInTheDocument();
  });

  it('shows a not-found state for a file outside the person’s scope', async () => {
    fakeApi(routes({ [`GET ${STUDENT_PATH}`]: apiError('not_found') }));
    renderApp(PATH);
    const heading = await screen.findByRole('heading', { name: 'This file is not available' });
    expect(illustrationIn(heading.closest('[role="status"]'))).not.toBeNull();
  });
});
