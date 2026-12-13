import { Button, FormMessage, Progress, toast } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { RotateCw, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { documentFailureMessage } from '@/lib/document-errors';
import { REJECTION_REASON_LABELS } from '@/lib/document-labels';
import { uploadDocument, type StorageTicket, type UploadSteps } from '@/lib/storage-upload';
import type { UploadChecker, UploadOutcome } from '@/lib/upload-polling';

/** The file types the upload check accepts. It decides by the file's bytes; this only narrows the picker. */
const ACCEPTED_FILES = 'application/pdf,image/jpeg,image/png,image/heic,.pdf,.jpg,.jpeg,.png,.heic';

/**
 * Uploads one file straight to storage with a ticket, then asks the API to
 * check it and waits for the check, which runs as a background job. Shows
 * progress and a way to cancel while the file moves, and says plainly what
 * the check found. A file whose check has not finished stays in quarantine;
 * "Check again" waits once more, or queues a new check if the last one failed.
 */
export function UploadControl({
  checker,
  name,
  label,
  requestTicket,
  onUploaded,
  send,
}: {
  /** Completes the file and waits for its check: a student's documents, or compliance files. */
  checker: UploadChecker;
  /** What is uploaded, for the progress label: "Passport". */
  name: string;
  /** The button: "Upload" or "Upload a new version". */
  label: string;
  requestTicket: () => Promise<StorageTicket>;
  /** Called after every completed check, so the file can refresh. */
  onUploaded: () => Promise<unknown>;
  /** For tests: replaces the transfer to storage. */
  send?: UploadSteps['send'];
}) {
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [percent, setPercent] = useState<number | undefined>();
  const [unsettled, setUnsettled] = useState<UploadOutcome | null>(null);

  // Leaving the screen stops an upload in flight.
  useEffect(() => () => controller.current?.abort(), []);

  const settle = async (result: UploadOutcome) => {
    const stillOpen = result.outcome === 'pending' || result.outcome === 'failed';
    setUnsettled(stillOpen ? result : null);
    if (result.outcome === 'clean') toast.success(`${name} uploaded and checked`);
    await onUploaded();
  };

  const upload = useMutation({
    mutationFn: (file: File) => {
      controller.current = new AbortController();
      setPercent(0);
      return uploadDocument(
        {
          requestTicket,
          complete: (documentId) =>
            checker.completeAndCheck(documentId, controller.current?.signal),
          ...(send ? { send } : {}),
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
        ? checker.completeAndCheck(last.documentId)
        : checker.waitForCheck(last.documentId),
    onSuccess: settle,
  });

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Clear the input so choosing the same file again starts a new upload.
    event.target.value = '';
    if (!file) return;
    setUnsettled(null);
    recheck.reset();
    upload.mutate(file);
  }

  const outcome = upload.data ?? recheck.data;
  const failure = upload.error ?? recheck.error;

  return (
    <div className="grid w-full justify-items-start gap-2 sm:w-auto sm:justify-items-end">
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_FILES}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={choose}
      />
      {upload.isPending ? (
        <div className="flex w-full items-center gap-2 sm:w-56">
          <Progress label={`Uploading ${name}`} {...(percent === 100 ? {} : { value: percent })} />
          <span className="text-muted-foreground tabular w-24 shrink-0 text-xs">
            {percent === 100 ? 'Checking' : `${String(percent ?? 0)}%`}
          </span>
          <Button
            variant="quiet"
            size="icon"
            aria-label={`Cancel the upload of ${name}`}
            onClick={() => controller.current?.abort()}
            disabled={percent === 100}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      ) : unsettled ? (
        <Button
          variant="secondary"
          size="sm"
          pending={recheck.isPending}
          onClick={() => recheck.mutate(unsettled)}
        >
          <RotateCw aria-hidden="true" />
          {recheck.isPending ? 'Checking' : 'Check again'}
        </Button>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => input.current?.click()}>
          <Upload aria-hidden="true" />
          {label}
        </Button>
      )}
      {/* A fixed width beside the row's title: a long message wraps here instead of squeezing the title. */}
      <div className="w-full empty:hidden sm:w-64">
        <UploadOutcome outcome={upload.isPending ? undefined : outcome} failure={failure} />
      </div>
    </div>
  );
}

function UploadOutcome({
  outcome,
  failure,
}: {
  outcome: UploadOutcome | undefined;
  failure: unknown;
}) {
  if (failure) {
    return (
      <FormMessage>
        {documentFailureMessage(failure, 'Could not upload the file. Try again.')}
      </FormMessage>
    );
  }
  if (outcome?.outcome === 'rejected') {
    return (
      <FormMessage>
        {outcome.rejectionReason
          ? REJECTION_REASON_LABELS[outcome.rejectionReason]
          : 'The upload check refused this file.'}
      </FormMessage>
    );
  }
  if (outcome?.outcome === 'failed') {
    return (
      <p role="status" className="text-muted-foreground text-xs leading-snug">
        The check could not finish, so the file stays unusable. Check again to run it once more.
      </p>
    );
  }
  if (outcome?.outcome === 'pending') {
    return (
      <p role="status" className="text-muted-foreground text-xs leading-snug">
        The file arrived, but its check has not finished. It stays unusable until the check passes.
      </p>
    );
  }
  return null;
}
