import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FakeStorageRequest as FakeRequest,
  lastStorageRequest as currentRequest,
} from '@/test/fake-storage';
import {
  sendToStorage,
  StorageUploadError,
  uploadDocument,
  type StorageTicket,
} from './storage-upload';

const TICKET: StorageTicket = {
  documentId: '00000000000000000000f101',
  uploadUrl: 'https://storage.synthetic.invalid/upload',
  fields: { signature: 'synthetic-signature', timestamp: '1' },
};
const FILE = new File(['synthetic'], 'synthetic.pdf', { type: 'application/pdf' });

describe('sendToStorage', () => {
  afterEach(() => {
    FakeRequest.autoFinishWith = undefined;
  });

  it('posts the signed fields and the file, without credentials, and reports progress', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeRequest);
    const progress: number[] = [];
    const sent = sendToStorage(TICKET, FILE, (percent) => progress.push(percent));
    const request = currentRequest();
    request.progress(1, 4);
    request.progress(4, 4);
    request.finish(200);
    await sent;
    expect(request.method).toBe('POST');
    expect(request.url).toBe(TICKET.uploadUrl);
    expect(request.withCredentials).toBe(false);
    expect(request.body?.get('signature')).toBe('synthetic-signature');
    expect(request.body?.get('file')).toBeInstanceOf(File);
    expect(progress).toEqual([25, 100]);
  });

  it.each([
    ['unreadable', (request: FakeRequest) => request.finish(400)],
    ['refused', (request: FakeRequest) => request.finish(500)],
    ['network', (request: FakeRequest) => request.fail()],
  ] as const)('fails as %s', async (failure, act) => {
    vi.stubGlobal('XMLHttpRequest', FakeRequest);
    const sent = sendToStorage(TICKET, FILE, () => undefined);
    act(currentRequest());
    await expect(sent).rejects.toMatchObject({ failure });
  });

  it('stops when the person cancels', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeRequest);
    const controller = new AbortController();
    const sent = sendToStorage(TICKET, FILE, () => undefined, controller.signal);
    controller.abort();
    await expect(sent).rejects.toMatchObject({ failure: 'aborted' });
  });
});

describe('uploadDocument', () => {
  it('asks for a ticket, sends the file, then asks for the check of that document', async () => {
    const send = vi.fn(() => Promise.resolve());
    const complete = vi.fn((documentId: string) =>
      Promise.resolve({
        documentId,
        studentId: '00000000000000000000d001',
        outcome: 'clean' as const,
        rejectionReason: null,
      }),
    );
    const result = await uploadDocument(
      { requestTicket: () => Promise.resolve(TICKET), complete, send },
      FILE,
      () => undefined,
    );
    expect(send).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledWith(TICKET.documentId);
    expect(result.outcome).toBe('clean');
  });

  it('does not ask for the check when the file did not reach storage', async () => {
    const complete = vi.fn();
    const upload = uploadDocument(
      {
        requestTicket: () => Promise.resolve(TICKET),
        complete,
        send: () => Promise.reject(new StorageUploadError('network')),
      },
      FILE,
      () => undefined,
    );
    await expect(upload).rejects.toBeInstanceOf(StorageUploadError);
    expect(complete).not.toHaveBeenCalled();
  });
});
