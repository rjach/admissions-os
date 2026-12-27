import type { UploadRejectionReason } from '@aos/shared';
import { Button, FormMessage, Progress } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { Camera, FileUp, RotateCw, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { t, type PlainKey } from '@/i18n/t';
import { ApiError } from '@/lib/api-client';
import { BLUR_VARIANCE_THRESHOLD, measureSharpness } from '@/lib/blur-check';
import { portalChanges, portalUploadChecker } from '@/lib/portal-api';
import { StorageUploadError, uploadDocument } from '@/lib/storage-upload';
import type { UploadOutcome } from '@/lib/upload-polling';

/** The file types the upload check accepts. It decides by the file's bytes; this only narrows the picker. */
const ACCEPTED_FILES = 'application/pdf,image/jpeg,image/png,image/heic,.pdf,.jpg,.jpeg,.png,.heic';
const PHOTO_FILES = 'image/*';

const REJECTION_TEXT: Record<UploadRejectionReason, PlainKey> = {
  type: 'documents.reject.type',
  size: 'documents.reject.size',
  pages: 'documents.reject.pages',
  malware: 'documents.reject.malware',
};

function failureText(error: unknown): string {
  if (error instanceof StorageUploadError) {
    if (error.failure === 'aborted') return t('documents.error.cancelled');
    if (error.failure === 'unreadable') return t('documents.error.unreadable');
    if (error.failure === 'refused') return t('documents.error.refused');
    return t('documents.error.network');
  }
  if (error instanceof ApiError && error.code === 'conflict')
    return t('documents.error.notAllowed');
  if (error instanceof ApiError && error.code === 'organisation_suspended') {
    return t('form.error.paused');
  }
  if (error instanceof ApiError && error.code === 'storage_not_configured') {
    return t('documents.error.storage');
  }
  return t('documents.error.general');
}

/**
 * Uploads one document from the camera or the phone's files: a ticket from the
 * API, the file straight to storage with progress, then the upload check. A
 * photo is first checked for blur in the browser; a blurry one gets a warning
 * and the student decides. Nothing is ever blocked by that check.
 */
export function UploadControl({
  checklistItemId,
  name,
  onUploaded,
}: {
  checklistItemId: string;
  /** The document's name, for the progress label. */
  name: string;
  /** Called after every finished check, so the checklist can refresh. */
  onUploaded: () => Promise<unknown>;
}) {
  const photoInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [percent, setPercent] = useState<number | undefined>();
  const [blurry, setBlurry] = useState<File | null>(null);
  const [unsettled, setUnsettled] = useState<UploadOutcome | null>(null);

  // Leaving the page stops an upload in flight.
  useEffect(() => () => controller.current?.abort(), []);

  const settle = async (result: UploadOutcome) => {
    setUnsettled(result.outcome === 'pending' || result.outcome === 'failed' ? result : null);
    await onUploaded();
  };

  const upload = useMutation({
    mutationFn: (file: File) => {
      controller.current = new AbortController();
      setPercent(0);
      return uploadDocument(
        {
          requestTicket: () => portalChanges.requestUploadTicket(checklistItemId),
          complete: (documentId) =>
            portalUploadChecker.completeAndCheck(documentId, controller.current?.signal),
        },
        file,
        setPercent,
        controller.current.signal,
      );
    },
    onSuccess: settle,
    onSettled: () => {
      controller.current = null;
      setPercent(undefined);
    },
  });

  const recheck = useMutation({
    mutationFn: (last: UploadOutcome) =>
      last.outcome === 'failed'
        ? portalUploadChecker.completeAndCheck(last.documentId)
        : portalUploadChecker.waitForCheck(last.documentId),
    onSuccess: settle,
  });

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Clear the input so choosing the same file again starts again.
    event.target.value = '';
    if (!file) return;
    setUnsettled(null);
    setBlurry(null);
    recheck.reset();
    upload.reset();
    const sharpness = await measureSharpness(file);
    if (sharpness !== null && sharpness < BLUR_VARIANCE_THRESHOLD) {
      setBlurry(file);
      return;
    }
    upload.mutate(file);
  }

  const outcome = upload.data ?? recheck.data;
  const failure = upload.error ?? recheck.error;

  return (
    <div className="grid gap-2">
      <input
        ref={photoInput}
        type="file"
        accept={PHOTO_FILES}
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => void choose(event)}
      />
      <input
        ref={fileInput}
        type="file"
        accept={ACCEPTED_FILES}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => void choose(event)}
      />
      {upload.isPending ? (
        <div className="flex items-center gap-2">
          <Progress
            label={t('documents.uploading', { name })}
            {...(percent === 100 ? {} : { value: percent })}
          />
          <span className="text-muted-foreground tabular w-20 shrink-0 text-xs">
            {percent === 100 ? t('documents.checking') : `${String(percent ?? 0)}%`}
          </span>
          <Button
            variant="quiet"
            size="icon"
            aria-label={t('documents.cancel', { name })}
            onClick={() => controller.current?.abort()}
            disabled={percent === 100}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ) : blurry ? (
        <div
          role="alert"
          className="border-warning/30 bg-warning/[0.08] grid gap-3 rounded-md border p-3"
        >
          <div className="grid gap-1">
            <p className="text-sm font-medium">{t('documents.blurry.title')}</p>
            <p className="text-muted-foreground text-[13px] leading-snug">
              {t('documents.blurry.description')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setBlurry(null);
                photoInput.current?.click();
              }}
            >
              {t('documents.blurry.retake')}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                upload.mutate(blurry);
                setBlurry(null);
              }}
            >
              {t('documents.blurry.upload')}
            </Button>
          </div>
        </div>
      ) : unsettled ? (
        <Button
          variant="secondary"
          size="sm"
          className="justify-self-start"
          pending={recheck.isPending}
          onClick={() => recheck.mutate(unsettled)}
        >
          <RotateCw aria-hidden="true" />
          {recheck.isPending ? t('documents.checking') : t('documents.checkAgain')}
        </Button>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => photoInput.current?.click()}>
            <Camera aria-hidden="true" />
            {t('documents.takePhoto')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
            <FileUp aria-hidden="true" />
            {t('documents.chooseFile')}
          </Button>
        </div>
      )}
      <Outcome outcome={upload.isPending ? undefined : outcome} failure={failure} />
    </div>
  );
}

function Outcome({ outcome, failure }: { outcome: UploadOutcome | undefined; failure: unknown }) {
  if (failure) return <FormMessage>{failureText(failure)}</FormMessage>;
  if (!outcome) return null;
  switch (outcome.outcome) {
    case 'rejected':
      return (
        <FormMessage>
          {outcome.rejectionReason
            ? t(REJECTION_TEXT[outcome.rejectionReason])
            : t('documents.reject.unknown')}
        </FormMessage>
      );
    case 'clean':
      return <FormMessage tone="success">{t('documents.uploaded')}</FormMessage>;
    case 'failed':
      return (
        <p role="status" className="text-muted-foreground text-xs leading-snug">
          {t('documents.failed')}
        </p>
      );
    case 'pending':
      return (
        <p role="status" className="text-muted-foreground text-xs leading-snug">
          {t('documents.pending')}
        </p>
      );
  }
}
