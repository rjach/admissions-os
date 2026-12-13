import { describe, expect, it } from 'vitest';
import { ApiError } from './api-client';
import { documentFailureMessage, refusedGates, STORAGE_NOT_SET_UP } from './document-errors';
import { StorageUploadError } from './storage-upload';

const FALLBACK = 'Could not do it. Try again.';

function apiError(code: ApiError['code'], issues?: { path: string; message: string }[]) {
  return new ApiError({
    code,
    message: 'raw server message',
    status: 400,
    ...(issues ? { issues } : {}),
  });
}

describe('documentFailureMessage', () => {
  it.each([
    [apiError('storage_not_configured'), STORAGE_NOT_SET_UP],
    [apiError('forbidden'), 'Your role cannot do this.'],
    [
      apiError('conflict', [{ path: 'file', message: 'items_not_settled' }]),
      'Every document must be approved or marked not applicable first.',
    ],
    [
      apiError('invalid_input', [{ path: 'body.reason', message: 'x' }]),
      expect.stringContaining('Say what is missing'),
    ],
    [new StorageUploadError('network'), 'The upload stopped. Check your connection and try again.'],
    [
      new StorageUploadError('unreadable'),
      'This file could not be stored. Check that it opens on your device, then save or scan it again and upload the new copy.',
    ],
    [new StorageUploadError('aborted'), 'The upload was cancelled.'],
    [new Error('raw'), FALLBACK],
  ])('words %o without the server’s message', (error, expected) => {
    const message = documentFailureMessage(error, FALLBACK);
    expect(message).toEqual(expected);
    expect(message).not.toContain('raw server message');
  });
});

describe('refusedGates', () => {
  it('lists the gates a refused stage move names', () => {
    const error = apiError('conflict', [
      { path: 'gate', message: 'signed_agreement' },
      { path: 'gate', message: 'file_approval' },
    ]);
    expect(refusedGates(error)).toEqual(['signed_agreement', 'file_approval']);
  });

  it('ignores codes it does not know and conflicts about other things', () => {
    expect(refusedGates(apiError('conflict', [{ path: 'gate', message: 'unknown_gate' }]))).toEqual(
      [],
    );
    expect(refusedGates(apiError('conflict'))).toEqual([]);
  });
});
