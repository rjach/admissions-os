import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, ok } from '@/test/fake-api';
import { FakeStorageRequest } from '@/test/fake-storage';
import { signedIn } from '@/test/portal-api';
import { renderApp } from '@/test/render-app';
import { STUDENT_ID, syntheticChecklist } from '@/test/synthetic/portal';

const ITEM = syntheticChecklist.items[0];
const DOCUMENT_ID = 'f0000000000000000000000c';
const TICKET = {
  documentId: DOCUMENT_ID,
  uploadUrl: 'https://storage.synthetic.invalid/upload',
  fields: { signature: 'synthetic-signature' },
};
const completion = (outcome: string, rejectionReason: string | null = null) => ({
  documentId: DOCUMENT_ID,
  studentId: STUDENT_ID,
  outcome,
  rejectionReason,
});

const PDF = new File(['synthetic'], 'synthetic.pdf', { type: 'application/pdf' });
const PHOTO = new File(['synthetic'], 'synthetic.jpg', { type: 'image/jpeg' });

afterEach(() => {
  FakeStorageRequest.autoFinishWith = undefined;
});

function uploadRoutes(outcome = completion('clean')) {
  if (!ITEM) throw new Error('The synthetic checklist needs an item');
  return {
    'GET /portal/documents': ok(syntheticChecklist),
    [`POST /portal/documents/${ITEM.id}/uploads`]: ok(TICKET),
    [`POST /portal/documents/uploads/${DOCUMENT_ID}/complete`]: ok(outcome),
  };
}

function itemRow(name: string): HTMLElement {
  const row = screen.getByRole('heading', { name }).closest('li');
  if (!row) throw new Error(`No row for ${name}`);
  return row;
}

/** Picks a file through the hidden input behind "Choose a file". */
function chooseFile(row: HTMLElement, file: File) {
  const input = row.querySelector('input[type="file"]:not([capture])');
  if (!(input instanceof HTMLInputElement)) throw new Error('No file input');
  fireEvent.change(input, { target: { files: [file] } });
}

/** A browser that decodes any image as flat grey: no edges, so it measures as blurry. */
function stubFlatImageDecoding() {
  const width = 8;
  vi.stubGlobal('createImageBitmap', () =>
    Promise.resolve({ width, height: width, close: () => undefined }),
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          drawImage: () => undefined,
          getImageData: () => ({ data: new Uint8ClampedArray(width * width * 4).fill(128) }),
        };
      }
    },
  );
}

describe('documents', () => {
  it('lists each item with its status, why it is needed and a return reason', async () => {
    signedIn({ 'GET /portal/documents': ok(syntheticChecklist) });
    renderApp('/documents');
    const passport = await screen.findByRole('heading', { name: 'Synthetic passport copy' });
    expect(passport).toBeInTheDocument();
    expect(within(itemRow('Synthetic passport copy')).getByText('Needed')).toBeInTheDocument();
    expect(screen.getByText('Synthetic reason from the pack.')).toBeInTheDocument();
    expect(
      screen.getByText('Returned: The synthetic page is cut off at the bottom.'),
    ).toBeInTheDocument();
    const approved = itemRow('Synthetic marksheet');
    expect(within(approved).getByText('Accepted')).toBeInTheDocument();
    expect(
      within(approved).queryByRole('button', { name: 'Choose a file' }),
    ).not.toBeInTheDocument();
  });

  it('offers the camera and the files for an item that takes an upload', async () => {
    signedIn({ 'GET /portal/documents': ok(syntheticChecklist) });
    renderApp('/documents');
    await screen.findByRole('heading', { name: 'Synthetic passport copy' });
    const row = itemRow('Synthetic passport copy');
    expect(within(row).getByRole('button', { name: 'Take a photo' })).toBeInTheDocument();
    expect(row.querySelector('input[capture="environment"]')).not.toBeNull();
  });

  it('says when nothing has been asked for yet', async () => {
    signedIn({ 'GET /portal/documents': ok({ items: [] }) });
    renderApp('/documents');
    expect(
      await screen.findByRole('heading', { name: 'No documents asked for yet' }),
    ).toBeInTheDocument();
  });

  it('uploads a file with a ticket, straight to storage, and reports the clean check', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeStorageRequest);
    FakeStorageRequest.autoFinishWith = 204;
    const api = signedIn(uploadRoutes());
    renderApp('/documents');
    await screen.findByRole('heading', { name: 'Synthetic passport copy' });
    chooseFile(itemRow('Synthetic passport copy'), PDF);
    expect(await screen.findByText(/Uploaded and checked/)).toBeInTheDocument();
    expect(FakeStorageRequest.last?.url).toBe(TICKET.uploadUrl);
    expect(FakeStorageRequest.last?.withCredentials).toBe(false);
    expect(api.callsTo(`POST /portal/documents/uploads/${DOCUMENT_ID}/complete`)).toHaveLength(1);
  });

  it('says why the check refused a file', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeStorageRequest);
    FakeStorageRequest.autoFinishWith = 204;
    signedIn(uploadRoutes(completion('rejected', 'size')));
    renderApp('/documents');
    await screen.findByRole('heading', { name: 'Synthetic passport copy' });
    chooseFile(itemRow('Synthetic passport copy'), PDF);
    expect(await screen.findByText(/The file is too large/)).toBeInTheDocument();
  });

  it('says how to fix a file storage could not read, instead of asking to try the same file again', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeStorageRequest);
    FakeStorageRequest.autoFinishWith = 400;
    signedIn(uploadRoutes());
    renderApp('/documents');
    await screen.findByRole('heading', { name: 'Synthetic passport copy' });
    chooseFile(itemRow('Synthetic passport copy'), PDF);
    expect(
      await screen.findByText(
        'This file could not be stored. Check that it opens on your phone, then save or scan it again and upload the new copy.',
      ),
    ).toBeInTheDocument();
  });

  it('warns about a blurry photo and uploads it anyway when the student chooses', async () => {
    stubFlatImageDecoding();
    vi.stubGlobal('XMLHttpRequest', FakeStorageRequest);
    FakeStorageRequest.autoFinishWith = 204;
    const api = signedIn(uploadRoutes());
    renderApp('/documents');
    await screen.findByRole('heading', { name: 'Synthetic passport copy' });
    chooseFile(itemRow('Synthetic passport copy'), PHOTO);
    expect(await screen.findByText('This photo may be blurry')).toBeInTheDocument();
    expect(api.callsTo(`POST /portal/documents/${ITEM?.id ?? ''}/uploads`)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Upload anyway' }));
    expect(await screen.findByText(/Uploaded and checked/)).toBeInTheDocument();
  });

  it('says plainly when an item no longer takes an upload', async () => {
    if (!ITEM) throw new Error('The synthetic checklist needs an item');
    signedIn({
      'GET /portal/documents': ok(syntheticChecklist),
      [`POST /portal/documents/${ITEM.id}/uploads`]: apiError('conflict'),
    });
    renderApp('/documents');
    await screen.findByRole('heading', { name: 'Synthetic passport copy' });
    chooseFile(itemRow('Synthetic passport copy'), PDF);
    expect(await screen.findByText(/does not take an upload now/)).toBeInTheDocument();
  });

  it('says calmly that uploads are paused when the consultancy’s account is suspended', async () => {
    if (!ITEM) throw new Error('The synthetic checklist needs an item');
    signedIn({
      'GET /portal/documents': ok(syntheticChecklist),
      [`POST /portal/documents/${ITEM.id}/uploads`]: apiError('organisation_suspended'),
    });
    renderApp('/documents');
    await screen.findByRole('heading', { name: 'Synthetic passport copy' });
    chooseFile(itemRow('Synthetic passport copy'), PDF);
    expect(
      await screen.findByText(
        'Uploads and messages to your consultancy are paused for now. Your saved documents are safe. Contact your counsellor directly.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/suspended/i)).not.toBeInTheDocument();
  });
});
